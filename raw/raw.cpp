// Ponte entre o LibRaw e a interface (frontend/raw/worker.js).
// Abre o RAW e devolve os três canais da câmera em 16 bits lineares, já com o
// balanço de branco da câmera e sem cortar as altas luzes. Cor, exposição e
// tons ficam para frontend/develop.js, que é onde os controles agem.
#include <emscripten/emscripten.h>
#include <algorithm>
#include "libraw/libraw.h"

static LibRaw lr;
static float info[16];
static int W, H;                   // tamanho final, já com a rotação da câmera
static int left, top_, cols, rows;   // a área da foto dentro de imgdata.image

// O branco que a Canon declara é menor que o ponto em que o sensor estoura. Se
// a foto passa dele, vale onde os valores dela se acumulam no topo, sem contar
// pixels quentes soltos.
static int white_level() {
  auto &c = lr.imgdata.color;
  auto &s = lr.imgdata.sizes;
  int declared = c.linear_max[0] ? c.linear_max[0] : c.maximum;
  auto *raw = lr.imgdata.rawdata.raw_image;
  if (!raw) return declared;
  static unsigned hist[65536];
  std::fill(hist, hist + 65536, 0);
  for (int y = 0; y < s.height; y++) {
    auto *row = raw + (y + s.top_margin) * (s.raw_pitch / 2) + s.left_margin;
    for (int x = 0; x < s.width; x++) hist[row[x]]++;
  }
  unsigned few = s.width * s.height / 100000, n = 0;
  int v = 65535;
  while (v > declared && (n += hist[v]) <= few) v--;
  return v;
}

// Em algumas câmeras o LibRaw deixa uma sobra em volta. O JPEG de dentro do RAW
// tem o tamanho que a câmera entrega, e a sobra é igual dos dois lados.
static void set_area(int half) {
  auto &s = lr.imgdata.sizes;
  cols = lr.imgdata.thumbnail.twidth >> half; rows = lr.imgdata.thumbnail.theight >> half;
  if (cols > s.iwidth || rows > s.iheight || cols < s.iwidth * .97 || rows < s.iheight * .97) { cols = s.iwidth; rows = s.iheight; }
  left = (s.iwidth - cols) / 2; top_ = (s.iheight - rows) / 2;
}

extern "C" {

EMSCRIPTEN_KEEPALIVE const char *raw_error(int code) { return libraw_strerror(code); }

// half: metade da resolução, sem interpolar o mosaico (bem mais rápido).
EMSCRIPTEN_KEEPALIVE int raw_open(const void *data, size_t size, int half) {
  int e = lr.open_buffer(data, size);
  if (e) return e;
  if ((e = lr.unpack())) return e;
  auto &c = lr.imgdata.color;
  auto &p = lr.imgdata.params;
  p.user_sat = white_level() - c.black - std::min({c.cblack[0], c.cblack[1], c.cblack[2], c.cblack[3]});
  p.adjust_maximum_thr = 0;
  p.use_camera_wb = 1;
  p.output_color = 0;
  p.highlight = 1;
  p.no_auto_bright = 1;
  p.output_bps = 16;
  p.half_size = half;
  p.user_qual = 3;   // AHD
  if ((e = lr.dcraw_process())) return e;

  auto &s = lr.imgdata.sizes;
  bool swap = s.flip & 4;
  set_area(half);
  W = swap ? rows : cols;
  H = swap ? cols : rows;
  float top = 0;
  for (int i = 0; i < 3; i++) top = std::max(top, c.pre_mul[i]);
  for (int i = 0; i < 3; i++) info[i] = c.pre_mul[i] / top;   // onde cada canal estoura, de 0 a 1
  for (int i = 0; i < 9; i++) info[3 + i] = c.rgb_cam[i / 3][i % 3];
  info[12] = W; info[13] = H;
  info[14] = W << half; info[15] = H << half;   // na resolução total
  return 0;
}

EMSCRIPTEN_KEEPALIVE float *raw_info() { return info; }
EMSCRIPTEN_KEEPALIVE const char *raw_model() { return lr.imgdata.idata.model; }

// Copia as linhas y0..y0+n, na orientação final, em RGB intercalado.
EMSCRIPTEN_KEEPALIVE void raw_rows(int y0, int n, unsigned short *out) {
  auto &s = lr.imgdata.sizes;
  for (int y = y0; y < y0 + n; y++)
    for (int x = 0; x < W; x++, out += 3) {
      int r = s.flip & 4 ? x : y, c = s.flip & 4 ? y : x;
      if (s.flip & 2) r = rows - 1 - r;
      if (s.flip & 1) c = cols - 1 - c;
      auto *q = lr.imgdata.image[(top_ + r) * s.iwidth + left + c];
      out[0] = q[0]; out[1] = q[1]; out[2] = q[2];
    }
}

// JPEG que a câmera grava dentro do RAW, a referência para o brilho inicial.
EMSCRIPTEN_KEEPALIVE int raw_thumb() {
  if (lr.unpack_thumb() || lr.imgdata.thumbnail.tformat != LIBRAW_THUMBNAIL_JPEG) return 0;
  return lr.imgdata.thumbnail.tlength;
}
EMSCRIPTEN_KEEPALIVE const char *raw_thumb_data() { return lr.imgdata.thumbnail.thumb; }
}
