"""Project-local reproducible dav1d builds. Run through windows-chrome.ps1.

Pinned upstream is never modified. A copied source applies one Meson dependency
patch for Emscripten without pthreads; decoder logic and filters are unchanged.
"""
from pathlib import Path
import argparse
import hashlib
import json
import os
import shutil
import subprocess
import sys
import time

parser = argparse.ArgumentParser()
parser.add_argument('--variants', nargs='+', choices=['single', 'simd', 'threaded'], default=['single', 'simd', 'threaded'])
parser.add_argument('--output')
parser.add_argument('--jobs', type=int, default=4)
parser.add_argument('--asset-version', choices=['v1', 'v2'], default='v2')
args = parser.parse_args()
pkg = Path(__file__).resolve().parent.parent
root = pkg.parent.parent
source = root / '.release-tmp/tools/dav1d-1.5.4'
emsdk = root / '.release-tmp/tools/emsdk'
emscripten = emsdk / 'upstream/emscripten'
python_libs = root / '.release-tmp/tools/python-libs'
commit = '54706fc6bc0cdecab7e9593974a4039cc038fca7'
env = os.environ.copy()
env.update(EM_CONFIG=str(emsdk / '.emscripten'), EM_CACHE=str(emscripten / 'cache'), PYTHONPATH=str(python_libs))
env['PATH'] = str(python_libs / 'bin') + os.pathsep + env['PATH']
def run(command, cwd=root):
    subprocess.run([str(part) for part in command], cwd=cwd, env=env, check=True)
actual = subprocess.check_output(['git', '-C', str(source), 'rev-parse', 'HEAD'], text=True).strip()
if actual != commit:
    raise RuntimeError(f'Expected {commit}; found {actual}')
if subprocess.check_output(['git', '-C', str(source), 'status', '--porcelain'], text=True).strip():
    raise RuntimeError('Upstream checkout must be pristine')
run([sys.executable, emscripten / 'emcc.py', '--version'])
cache = pkg / '.cache' / ('build-' + str(time.time_ns()))
cache.mkdir(parents=True)
out = Path(args.output).resolve() if args.output else pkg / 'wasm'
if not out.is_relative_to(root):
    raise RuntimeError('Build output must stay in the workspace')
out.mkdir(parents=True, exist_ok=True)
copied = cache / 'source'
shutil.copytree(source, copied, ignore=shutil.ignore_patterns('.git', '__pycache__'))
meson = copied / 'meson.build'
before = meson.read_text(encoding='utf-8')
original = "    thread_dependency = dependency('threads')"
replacement = """    # MXWF: libc pthread stubs when Emscripten n_threads=1; retain real threads otherwise.
    if host_machine.system() == 'emscripten' and cc.get_define('__EMSCRIPTEN_PTHREADS__').strip() == ''
        thread_dependency = declare_dependency()
    else
        thread_dependency = dependency('threads')
    endif"""
if before.count(original) != 1:
    raise RuntimeError('Pinned Meson thread patch no longer applies')
meson.write_text(before.replace(original, replacement), encoding='utf-8')
(cache / 'meson-thread.patch.txt').write_text(original + '\n=>\n' + replacement + '\n', encoding='utf-8')
exports = ['mxwf_abi_version', 'mxwf_alloc', 'mxwf_free', 'mxwf_decoder_create', 'mxwf_decoder_decode', 'mxwf_decoder_flush', 'mxwf_decoder_reset', 'mxwf_decoder_receive_frame', 'mxwf_frame_release', 'mxwf_decoder_destroy', 'mxwf_debug_live_frames', 'mxwf_debug_live_bytes']
identity = {'upstream': 'dav1d 1.5.4', 'commit': commit, 'compiler': 'Emscripten 4.0.15', 'meson': '1.7.2', 'ninja': '1.11.1.3', 'mesonOriginalSha256': hashlib.sha256(before.encode()).hexdigest(), 'mesonPatchedSha256': hashlib.sha256(meson.read_bytes()).hexdigest(), 'wrapperSha256': hashlib.sha256((pkg / 'native/mxwf_dav1d.c').read_bytes()).hexdigest(), 'variants': {}}
for variant in args.variants:
    prefix = 'dav1d-av1' if args.asset_version == 'v1' else 'dav1d-av1-v2'
    wasm = out / f'{prefix}-{variant}.wasm'
    if wasm.exists():
        raise RuntimeError(f'Refusing to overwrite {wasm}; supply a fresh --output directory')
    flags = ['-O3', '-sSUPPORT_LONGJMP=wasm', f'-ffile-prefix-map={copied.as_posix()}=/dav1d', f'-ffile-prefix-map={cache.as_posix()}=/build']
    if variant == 'simd': flags.append('-msimd128')
    if variant == 'threaded': flags.append('-pthread')
    cross = cache / f'{variant}.ini'
    def arr(values):
        return '[' + ', '.join("'" + str(value).replace('\\', '/').replace("'", "\\'") + "'" for value in values) + ']'
    cross.write_text("[binaries]\nc = " + arr([sys.executable, emscripten / 'emcc.py']) + "\nar = " + arr([sys.executable, emscripten / 'emar.py']) + "\nstrip = " + arr([emsdk / 'upstream/bin/llvm-strip.exe']) + "\n[host_machine]\nsystem = 'emscripten'\ncpu_family = 'wasm32'\ncpu = 'wasm32'\nendian = 'little'\n[properties]\nneeds_exe_wrapper = true\n[built-in options]\nc_args = " + arr(flags) + "\nc_link_args = " + arr(flags) + '\n', encoding='utf-8')
    build = cache / variant
    options = ['--default-library=static', '-Denable_asm=false', '-Denable_tools=false', '-Denable_tests=false', '-Denable_examples=false', '-Denable_docs=false', '-Dlogging=false', '-Dbitdepths=8']
    run([sys.executable, '-m', 'mesonbuild.mesonmain', 'setup', build, copied, '--cross-file', cross, *options])
    run([python_libs / 'bin/ninja.exe', '-C', build, '-j', args.jobs])
    link = [sys.executable, emscripten / 'emcc.py', pkg / 'native/mxwf_dav1d.c', build / 'src/libdav1d.a', *flags, f'-DMXWF_DECODER_THREADS={2 if variant == "threaded" else 1}', '-I', copied / 'include', '-I', build / 'include', '--no-entry', '-sSTANDALONE_WASM=1', '-sFILESYSTEM=0', '-sALLOW_MEMORY_GROWTH=0', '-sINITIAL_MEMORY=268435456', '-sSTACK_SIZE=5242880', '-sMALLOC=emmalloc', '-sEXPORTED_FUNCTIONS=' + json.dumps(['_' + name for name in exports]), '-o', wasm]
    run(link)
    identity['variants'][variant] = {'sha256': hashlib.sha256(wasm.read_bytes()).hexdigest(), 'sizeBytes': wasm.stat().st_size, 'cFlags': flags, 'mesonOptions': options, 'linkCommand': [str(value) for value in link]}
    identity_name = 'build-identity.json' if args.asset_version == 'v1' else 'build-identity-v2.json'
    (out / identity_name).write_text(json.dumps(identity, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({variant: identity['variants'][variant]}, indent=2), flush=True)
