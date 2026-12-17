#include "genie.h"
#include <stdlib.h>
#include <stdio.h>
#include <time.h>

static Genie g;
static void emit(int n){
    if(n<=0 || n>=GENIE_CAPACITY)abort();
    fwrite(&n,sizeof(n),1,stdout);
    fwrite(g.list,sizeof(float),n,stdout);
}
int main(void){
    genie_init(&g);
    for(int j=0;j<32;j++){
        g.p[G_TIME]=j*.375;
        g.p[G_AGE]=j*.125;
        g.p[G_MOTION]=j*.25;
        g.p[G_OPEN]=g.p[G_GLITTER]=(j<4?j*.25:1);
        g.p[G_MOVING]=j!=6;
        g.p[G_waveLine]=j==7?0:100;
        g.p[G_waveFill]=j==8?0:88;
        g.p[G_glass]=j==9?0:82;
        genie_meter(g.p+G_U_NOW,.045,(j%7)/6.,72);
        genie_meter(g.p+G_A_NOW,.045,(j%3)/2.,72);
        emit(genie_draw(&g));
    }
    emit(genie_compact(&g,347,2,.7,.3));
    for(int i=-8;i<=8;i++){
        genie_glide(g.list,1.5,1.5,i*.01,1);emit(3);
        for(int j=-6;j<=6;j++){
            genie_dial(g.list,j/12.);emit(GENIE_DIAL_FLOATS);
            g.list[0]=genie_ease((j+6)/12.,4.3);emit(1);
        }
    }
    clock_t start=clock();
    for(int j=0;j<1000;j++){
        g.p[G_MOTION]=j/60.;
        if(!genie_draw(&g))abort();
    }
    fprintf(stderr,"Native frame preparation (1000 frames, CPU only) %.3f ms/frame\n",
            (double)(clock()-start)/CLOCKS_PER_SEC);
}
