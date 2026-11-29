"""Regenerate browser remux fixtures without replacing retained outputs.

Use a project-local FFmpeg executable through windows-chrome.ps1. Stable odd,
10-bit and grain fixtures are already checked in under this package's tests.
"""
from pathlib import Path
import argparse
import hashlib
import json
import subprocess

parser=argparse.ArgumentParser()
parser.add_argument('--ffmpeg', required=True)
args=parser.parse_args()
pkg=Path(__file__).resolve().parent.parent
root=pkg.parent.parent
ffmpeg=Path(args.ffmpeg).resolve()
if not ffmpeg.is_relative_to(root): raise RuntimeError('Use a project-local FFmpeg tool')
version=subprocess.check_output([str(ffmpeg), '-version'], text=True)
out=root/'tests/media/generated/av1'
out.mkdir(parents=True, exist_ok=True)
mp4=root/'tests/media/fixtures/mp4-av1-main-8bit-aac.mp4'
mkv=root/'tests/media/fixtures/mkv-av1-p0-8bit-opus.mkv'
commands=[
  ('av1-main8-video-only.mp4', ['-i', str(mp4), '-map', '0:v:0', '-c', 'copy', '-an'], mp4),
  ('av1-main8-opus.webm', ['-i', str(mkv), '-map', '0:v:0', '-map', '0:a:0', '-c', 'copy'], mkv),
  ('av1-main8-video-only.webm', ['-i', str(mkv), '-map', '0:v:0', '-c', 'copy', '-an'], mkv),
  ('av1-main8-opus-continuous-40s.webm', ['-stream_loop', '-1', '-i', str(mkv), '-t', '40', '-map', '0:v:0', '-map', '0:a:0', '-c', 'copy'], mkv),
]
for name, options, source in commands:
    path=out/name
    if path.exists():
        print(f'Retained {path}', flush=True)
        continue
    command=[str(ffmpeg), '-hide_banner', '-nostdin', '-n', *options, str(path)]
    subprocess.run(command, cwd=root, check=True)
    identity={'command':command,'ffmpegVersion':version,'ffmpegSha256':hashlib.sha256(ffmpeg.read_bytes()).hexdigest(),'sourceSha256':hashlib.sha256(source.read_bytes()).hexdigest(),'sha256':hashlib.sha256(path.read_bytes()).hexdigest(),'sizeBytes':path.stat().st_size,'meaning':'Actual AV1 compressed-source remux with continuous timestamps. No playback looping seek.'}
    (out/(name+'.source.json')).write_text(json.dumps(identity,indent=2)+'\n',encoding='utf-8')
odd=out/'av1-main8-641x359.webm'
if not odd.exists():
    for suffix in ['', '.source.json']:
        (out/(odd.name+suffix)).write_bytes((pkg/'tests/fixtures'/(odd.name+suffix)).read_bytes())
