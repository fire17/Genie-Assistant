#ifndef GENIE_CORE_H
#define GENIE_CORE_H
/* Host supplies time, meters, motion settings and a caller-owned work buffer.
 * One instance per surface. No platform APIs, heap allocation, threads or IO. */
#ifdef __cplusplus
extern "C" {
#endif
enum { GENIE_WIDTH=390, GENIE_SEGMENTS=260, GENIE_CAPACITY=32768 };
enum {
    G_TIME,G_AGE,G_TOUCH,G_MOTION,G_OPEN,G_GLITTER,G_MOVING,
    G_U_NOW,G_U_LIT,G_U_SLOW,G_U_PHASE,G_A_NOW,G_A_LIT,G_A_SLOW,G_A_PHASE,
#define STYLE(k,v) G_##k,
#include "style.def"
#undef STYLE
    G_COUNT
};
typedef struct {
    float p[G_COUNT];
    float list[GENIE_CAPACITY];
    double bell[GENIE_SEGMENTS+1], path[2][6][GENIE_SEGMENTS+1];
    int count;
} Genie;
/* A wheel uses unbounded cell coordinates. Hosts only wrap the labels.
 * Plan is [target, milliseconds, easing exponent]. Each of seven projected
 * cells has [translation, horizontal scale, vertical scale, opacity]. */
enum { GENIE_DIAL_CELLS=7, GENIE_DIAL_FLOATS=4*GENIE_DIAL_CELLS };
void genie_glide(float *out,double from,double target,double velocity,int motion);
double genie_ease(double fraction,double power);
void genie_dial(float *out,double fraction);
void genie_init(Genie *g);
int genie_draw(Genie *g);
void genie_meter(float *state,double dt,double sample,double smoothing);
int genie_compact(Genie *g,double width,double t,double user,double reply);
#ifdef __cplusplus
}
#endif
#endif
