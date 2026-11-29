#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include "dav1d/dav1d.h"

#ifndef MXWF_DECODER_THREADS
#define MXWF_DECODER_THREADS 1
#endif
#define MXWF_MAX_PIXELS (16u * 1024u * 1024u)
#define MXWF_MAX_BYTES (64u * 1024u * 1024u)
#define MXWF_MAX_FRAMES 16u

typedef struct MxwfDecoder MxwfDecoder;
typedef struct MxwfFrame MxwfFrame;
struct MxwfFrame {
  uint32_t descriptor[40];
  uint32_t token, allocation_bytes;
  MxwfDecoder *owner;
  MxwfFrame *queue_next, *global_next;
};
struct MxwfDecoder {
  Dav1dContext *context;
  uint32_t display_width, display_height;
  uint32_t color_primaries, color_transfer, color_matrix;
  MxwfFrame *queue_head, *queue_tail;
};
static MxwfFrame *frames;
static uint32_t next_token = 1, live_frames, live_bytes;

static void free_frame(MxwfFrame *frame) {
  MxwfFrame **cursor = &frames;
  while (*cursor && *cursor != frame) cursor = &(*cursor)->global_next;
  if (*cursor) *cursor = frame->global_next;
  live_frames--;
  live_bytes -= frame->allocation_bytes;
  free(frame);
}
static void release_frames(MxwfDecoder *decoder) {
  MxwfFrame *frame = frames;
  while (frame) {
    MxwfFrame *next = frame->global_next;
    if (frame->owner == decoder) free_frame(frame);
    frame = next;
  }
  decoder->queue_head = decoder->queue_tail = NULL;
}
static void plane(uint32_t *d, unsigned index, uint32_t offset, uint32_t stride,
                  uint32_t rows, uint32_t row_bytes) {
  unsigned base = 24 + 5 * index;
  d[base] = offset; d[base+1] = stride; d[base+2] = rows;
  d[base+3] = row_bytes; d[base+4] = stride * rows;
}
static uint32_t primaries(enum Dav1dColorPrimaries value) {
  switch (value) {
    case DAV1D_COLOR_PRI_BT709: return 1;
    case DAV1D_COLOR_PRI_BT470BG: case DAV1D_COLOR_PRI_BT601: return 3;
    default: return 0;
  }
}
static uint32_t transfer(enum Dav1dTransferCharacteristics value) {
  switch (value) {
    case DAV1D_TRC_BT709: return 1;
    case DAV1D_TRC_BT601: case DAV1D_TRC_BT470BG: return 2;
    case DAV1D_TRC_SRGB: return 3;
    default: return 0;
  }
}
static uint32_t matrix(enum Dav1dMatrixCoefficients value) {
  switch (value) {
    case DAV1D_MC_IDENTITY: return 1;
    case DAV1D_MC_BT709: return 2;
    case DAV1D_MC_BT470BG: case DAV1D_MC_BT601: return 4;
    default: return 0;
  }
}
static int queue_picture(MxwfDecoder *decoder, const Dav1dPicture *pic) {
  if (!pic->seq_hdr || !pic->frame_hdr || pic->seq_hdr->profile != 0 ||
      pic->p.bpc != 8 || pic->p.layout != DAV1D_PIXEL_LAYOUT_I420) return -20;
  /* Film grain is an independent, unverified scope. Do not silently omit it. */
  if (pic->seq_hdr->film_grain_present) return -27;
  uint32_t cp=primaries(pic->seq_hdr->pri), ct=transfer(pic->seq_hdr->trc), cm=matrix(pic->seq_hdr->mtrx);
  /* Refuse known, unrepresentable metadata; never relabel HDR/wide gamut as SDR. */
  if ((!cp && pic->seq_hdr->pri != DAV1D_COLOR_PRI_UNKNOWN) ||
      (!ct && pic->seq_hdr->trc != DAV1D_TRC_UNKNOWN) ||
      (!cm && pic->seq_hdr->mtrx != DAV1D_MC_UNKNOWN)) return -28;
  /* Bitstream first, supported container hints second, explicit unspecified-SDR BT709 default last. */
  if (!cp) cp=decoder->color_primaries ? decoder->color_primaries : 1;
  if (!ct) ct=decoder->color_transfer ? decoder->color_transfer : 1;
  if (!cm) cm=decoder->color_matrix ? decoder->color_matrix : 2;
  if (pic->p.w <= 0 || pic->p.h <= 0 || pic->p.w > 16384 || pic->p.h > 16384 ||
      (uint64_t)pic->p.w * pic->p.h > MXWF_MAX_PIXELS) return -21;
  uint32_t w = pic->p.w, h = pic->p.h, cw = (w+1)/2, ch = (h+1)/2;
  if (!pic->data[0] || !pic->data[1] || !pic->data[2] ||
      pic->stride[0] < w || pic->stride[1] < cw) return -22;
  if (pic->m.timestamp < 0 || pic->m.duration < 0 ||
      pic->m.timestamp > 9007199254740991LL || pic->m.duration > 9007199254740991LL) return -23;
  uint32_t ys = (w+15)&~15u, cs = (cw+15)&~15u;
  uint64_t bytes = sizeof(MxwfFrame) + (uint64_t)ys*h + 2*(uint64_t)cs*ch;
  if (bytes > MXWF_MAX_BYTES || live_frames >= MXWF_MAX_FRAMES ||
      bytes + live_bytes > MXWF_MAX_BYTES) return -24;
  MxwfFrame *frame = calloc(1, (size_t)bytes);
  if (!frame) return -25;
  frame->owner = decoder; frame->allocation_bytes = bytes;
  frame->token = next_token++;
  if (!frame->token) frame->token = next_token++;
  uint8_t *y = (uint8_t *)(frame+1), *u = y+ys*h, *v = u+cs*ch;
  for (unsigned row=0; row<h; row++) memcpy(y+row*ys, (uint8_t *)pic->data[0]+row*pic->stride[0], w);
  for (unsigned row=0; row<ch; row++) {
    memcpy(u+row*cs, (uint8_t *)pic->data[1]+row*pic->stride[1], cw);
    memcpy(v+row*cs, (uint8_t *)pic->data[2]+row*pic->stride[1], cw);
  }
  uint32_t *d = frame->descriptor;
  d[0]=0x4d585746; d[1]=1; d[2]=160; d[3]=frame->token; d[4]=1;
  /* The duration-present bit travels with the original packet, including EOS drain. */
  d[5]=(uint32_t)pic->m.offset & 1;
  if (pic->frame_hdr->frame_type == DAV1D_FRAME_TYPE_KEY) d[5] |= 2;
  d[6]=w; d[7]=h; d[10]=w; d[11]=h;
  d[12]=decoder->display_width ? decoder->display_width : w;
  d[13]=decoder->display_height ? decoder->display_height : h;
  d[14]=(uint64_t)pic->m.timestamp; d[15]=(uint64_t)pic->m.timestamp >> 32;
  d[16]=(uint64_t)pic->m.duration; d[17]=(uint64_t)pic->m.duration >> 32;
  d[18]=cp; d[19]=ct;
  d[20]=cm; d[21]=pic->seq_hdr->color_range ? 2 : 1; d[22]=3;
  plane(d,0,(uintptr_t)y,ys,h,w); plane(d,1,(uintptr_t)u,cs,ch,cw); plane(d,2,(uintptr_t)v,cs,ch,cw);
  frame->global_next=frames; frames=frame;
  if (decoder->queue_tail) decoder->queue_tail->queue_next=frame;
  else decoder->queue_head=frame;
  decoder->queue_tail=frame; live_frames++; live_bytes+=bytes;
  return 0;
}
static int collect(MxwfDecoder *decoder, unsigned *count) {
  *count = 0;
  for (;;) {
    Dav1dPicture pic = {0};
    int result = dav1d_get_picture(decoder->context, &pic);
    if (result == DAV1D_ERR(EAGAIN)) return 0;
    if (result < 0) return result;
    result = queue_picture(decoder, &pic);
    dav1d_picture_unref(&pic);
    if (result) return result;
    if (++*count > MXWF_MAX_FRAMES) return -24;
  }
}
uint32_t mxwf_abi_version(void) { return 1; }
uint32_t mxwf_alloc(uint32_t bytes) {
  return bytes && bytes <= MXWF_MAX_BYTES ? (uintptr_t)malloc(bytes) : 0;
}
void mxwf_free(uint32_t pointer) { free((void *)(uintptr_t)pointer); }
uint32_t mxwf_decoder_create(uint32_t w, uint32_t h, uint32_t pri, uint32_t trc, uint32_t mc, uint32_t range) {
  (void)range;
  if (pri>3 || trc>3 || mc>4) return 0;
  if (!w || !h || w>16384 || h>16384 || (uint64_t)w*h>MXWF_MAX_PIXELS) return 0;
  MxwfDecoder *decoder=calloc(1,sizeof(*decoder));
  if (!decoder) return 0;
  Dav1dSettings settings;
  dav1d_default_settings(&settings);
  settings.n_threads=MXWF_DECODER_THREADS; settings.max_frame_delay=1;
  settings.frame_size_limit=MXWF_MAX_PIXELS; settings.strict_std_compliance=1;
  settings.apply_grain=1; settings.output_invisible_frames=0;
  settings.logger.callback=NULL;
  if (dav1d_open(&decoder->context,&settings)<0) { free(decoder); return 0; }
  decoder->display_width=w; decoder->display_height=h;
  decoder->color_primaries=pri; decoder->color_transfer=trc; decoder->color_matrix=mc;
  return (uintptr_t)decoder;
}
int32_t mxwf_decoder_decode(uint32_t handle, uint32_t pointer, uint32_t bytes,
                           uint32_t pts_lo, uint32_t pts_hi, uint32_t dur_lo, uint32_t dur_hi, uint32_t flags) {
  MxwfDecoder *decoder=(void *)(uintptr_t)handle;
  if (!decoder || !decoder->context || !pointer || !bytes || bytes>MXWF_MAX_BYTES || (flags&~3u)) return -1;
  Dav1dData data={0};
  uint8_t *destination=dav1d_data_create(&data,bytes);
  if (!destination) return -2;
  memcpy(destination,(void *)(uintptr_t)pointer,bytes);
  data.m.timestamp=(uint64_t)pts_lo | ((uint64_t)pts_hi<<32);
  data.m.duration=(uint64_t)dur_lo | ((uint64_t)dur_hi<<32);
  data.m.offset=flags;
  int result=0;
  while (data.sz) {
    size_t remaining=data.sz;
    result=dav1d_send_data(decoder->context,&data);
    if (result<0 && result!=DAV1D_ERR(EAGAIN)) break;
    unsigned count;
    result=collect(decoder,&count);
    if (result) break;
    if (data.sz == remaining && !count) { result=-3; break; }
  }
  /* EAGAIN does not transfer ownership; send success does. unref is safe for both. */
  dav1d_data_unref(&data);
  return result;
}
int32_t mxwf_decoder_flush(uint32_t handle) {
  MxwfDecoder *decoder=(void *)(uintptr_t)handle;
  if (!decoder || !decoder->context) return -1;
  unsigned count; return collect(decoder,&count);
}
int32_t mxwf_decoder_reset(uint32_t handle) {
  MxwfDecoder *decoder=(void *)(uintptr_t)handle;
  if (!decoder || !decoder->context) return -1;
  release_frames(decoder); dav1d_flush(decoder->context); return 0;
}
uint32_t mxwf_decoder_receive_frame(uint32_t handle) {
  MxwfDecoder *decoder=(void *)(uintptr_t)handle;
  if (!decoder || !decoder->queue_head) return 0;
  MxwfFrame *frame=decoder->queue_head;
  decoder->queue_head=frame->queue_next;
  if (!decoder->queue_head) decoder->queue_tail=NULL;
  frame->queue_next=NULL; return (uintptr_t)frame->descriptor;
}
void mxwf_frame_release(uint32_t token) {
  for (MxwfFrame *frame=frames; frame; frame=frame->global_next)
    if (frame->token==token) { free_frame(frame); return; }
}
void mxwf_decoder_destroy(uint32_t handle) {
  MxwfDecoder *decoder=(void *)(uintptr_t)handle;
  if (!decoder) return;
  release_frames(decoder); dav1d_close(&decoder->context); free(decoder);
}
uint32_t mxwf_debug_live_frames(void) { return live_frames; }
uint32_t mxwf_debug_live_bytes(void) { return live_bytes; }
