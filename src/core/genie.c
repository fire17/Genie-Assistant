#include "genie.h"
#ifdef __wasm__
extern double sin(double),cos(double),exp(double),pow(double,double),expm1(double);
#else
#include <math.h>
#endif
#define PI 3.141592653589793
#define W GENIE_WIDTH
#define N GENIE_SEGMENTS
#define S(k) (g->p[G_##k]*.01)
static double min(double a,double b){return a<b?a:b;}
static double max(double a,double b){return a>b?a:b;}
static double unit(double x){return min(1,max(0,x));}
static double curve(double x){x=unit(x);return x*x*(3-2*x);}
static double mix(double a,double b,double u){return a+(b-a)*u;}
static double square(double x){return x*x;}
static double mod(double val,double base){return val-(int)(val/base)*base;}
static double smooth(double a,double b,double dt,double rise,double decay){
    return a+(b-a)*-expm1(-dt/(b>a?rise:decay));
}
void genie_meter(float *z,double dt,double sample,double smoothing){
    dt=min(.09,max(0,dt));
    double s=smoothing*.01,prev=z[1];
    z[0]=smooth(z[0],unit(sample),dt,.018+.036*s,.045+.085*s);
    z[1]=smooth(prev,z[0],dt,.026+.071*s,.042+.107*s);
    z[2]=smooth(z[2],z[1],dt,.10+.13*s,.17+.12*s);
    z[3]+=.5*(prev+z[1])*dt;
}
void genie_init(Genie *g){
    for(int i=0;i<G_COUNT;i++)g->p[i]=0;
#define STYLE(k,v) g->p[G_##k]=v;
#include "style.def"
#undef STYLE
    g->p[G_TOUCH]=195;g->p[G_MOVING]=1;
    for(int j=0;j<=N;j++)g->bell[j]=.13+.87*pow(max(0,sin(PI*j/N)),1.55);
    g->count=0;
}
/* Frame stream: one flat list of floats, RGB encoded as exact 24-bit integers.
 * Stops, blend order, path sampling and the complete palette live here.
 * Hosts only translate graphics primitives into Canvas / Android Canvas calls. */
enum { END, GRADIENT, RECT, GLOW, DOT, CLIP, RESTORE, PATH, STROKE, BAND, HALO, BLEND };
enum { OVER, SCREEN, ADD };
static inline void put(Genie *g,double x){
    if(g->count<GENIE_CAPACITY)g->list[g->count++]=(float)x;
}
#define P(x) put(g,(x))
static void blend(Genie *g,int op){P(BLEND);P(op);}
static void gradient(Genie *g,int id,int n,const unsigned *colors,const double *stops,double h){
    P(GRADIENT);P(id);P(n);P(h);
    for(int i=0;i<n;i++){
        unsigned c=colors[i];P(c>>8);P(c&255);P(stops?stops[i]:i/(double)(n-1));
    }
}
#define GRAD(id,...) gradient(g,id,sizeof((unsigned[]){__VA_ARGS__})/sizeof(unsigned),(unsigned[]){__VA_ARGS__},0,0)
static void rect(Genie *g,int gradient_id,double y,double height,double a){
    P(RECT);P(gradient_id);P(y);P(height);P(unit(a));
}
static void glow(Genie *g,unsigned rgba,double x,double y,double rx,double ry,double opacity){
    double a=unit(opacity)*(rgba&255)/255;
    if(a<.0001||ry<.001)return;
    P(GLOW);P(rgba>>8);P(rgba&255);P(unit(opacity));P(x);P(y);P(rx);P(ry);
}
static void disk(Genie *g,unsigned color,double x,double y,double radius,double a){
    if(a<.0001)return;
    P(DOT);P(color);P(unit(a));P(x);P(y);P(radius);
}
static void rail(Genie *g,double t,double h,double u,double a,double opacity){
    if(!opacity)return;
    GRAD(2,0x159fbaff,0x4473c6ff,0x6260c7ff,0x9063c8ff,0xe58eb1ff,0xffb39aff);
    gradient(g,3,5,(unsigned[]){0xeeffff75,0x14226a1a,0x2d219851,0x3022701c,0xedfcff70},0,h);
    P(CLIP);P(h);
    rect(g,2,-h,2*h,opacity*.89);rect(g,3,-h,2*h,opacity*.89);
    const unsigned cool[]={0x62ffeef0,0x6ebfffee,0x9cdcffef,0x898affe0,0x8affffed};
    const unsigned warm[]={0xffecb9eb,0xec91eaee,0xd4a5ffdd,0xffcbb4eb,0xffdfdce0};
    double shift=t*46+4.5*sin(t*1.16);
    for(int i=0;i<7;i++){
        double x=W+72-mod(shift*.96+i*(W+144)/7.,W+144),q=.5+.5*sin(i*3.7+1.28*t);
        double y=h*.64*cos(3.55*i+t);
        glow(g,cool[i%5],x,y,45+24*q,h*2.2,opacity*.89*(.43+.5*u));
        glow(g,warm[i%5],x+17,y,44+23*q,h*1.97,opacity*.89*(.28+.56*a));
    }
    P(RESTORE);
}
static void strands(Genie *g,int side,double t,double h,const float *meter){
    double (*path)[N+1]=g->path[side];
    double bend=S(elasticity),amp=S(amplitude),phase=meter[3];
    double energy=unit(meter[1]*1.05),body=unit(meter[2]*1.11);
    double angle=2.12*t+1.42*phase,separation=2.16+.43*sin(.87*t+.35*phase);
    double lift=amp*(.69*energy+.31*body),d=1-unit(.69*energy+.31*body);
    double drift=h*.86*amp*d*d*d,means[3]={0,0,0},total=0;
    for(int j=0;j<=N;j++){
        double x=j*(W/(double)N),bell=g->bell[j];
        double base=.036*x+angle+bend*(.92*sin(.014*x+.78*t+.32*phase)+.35*sin(.019*x-.59*t+.76)+.60*body*sin(.017*x+.63*t-2));
        double ya=sin(base+.40+bend*.42*sin(.009*x+.39*t));
        double yb=sin(base+separation+.40+bend*(.39*cos(.013*x-.54*t)+.003*(x-195)));
        double yd=sin(base+4.53+bend*(.48*sin(.020*x+.57*t+1.8)-.0037*(x-195)+.32*cos(.67*t)));
        double common=.70*(ya+yb+yd)/3;
        double v=(h*.42*(.30+.70*bell)+(lift*18.6+drift)*bell)*(.96+.04*sin(.022*x+.87*t));
        double fold=(.12*h+3.25*lift)*bell;
        path[0][j]=v*(ya-common);path[1][j]=.91*v*(yb-common);path[2][j]=.83*v*(yd-common);
        path[3][j]=fold*cos(base+.62);path[4][j]=fold*sin(base+1.68);path[5][j]=fold*sin(base+3.38);
        for(int k=0;k<3;k++)means[k]+=path[k][j];
        total+=bell;
    }
    for(int k=0;k<3;k++)for(int j=0;j<=N;j++)path[k][j]-=g->bell[j]*means[k]/total;
}
static void stroke(Genie *g,int paint,double alpha,double w){
    P(STROKE);P(paint);P(unit(alpha));P(w);
}
static void current(Genie *g,int side,int line,double t,double sound,double opacity){
    int family=side?(line?G_aiLine:G_aiFill):(line?G_userLine:G_userFill);
    double base=opacity*.94*(line?S(waveLine):S(waveFill))*g->p[family]/100;
    if(base<.00001)return;
    double (*path)[N+1]=g->path[side];
    int fill=4+side*4,lights=fill+1,pearly=fill+2,color=fill+3;
    if(!line){
        blend(g,OVER);
        for(int k=0;k<3;k++){
            double a=base*g->p[family+1+k]*.01;
            if(!a)continue;
            P(BAND);P(k==2?fill:color);P(a*(k==0?.53:k==1?.23:.25));
            for(int j=0;j<=N;j++)P(path[k][j]);
            for(int j=N;j>=0;j--)P(path[(k+1)%3][j]);
        }
    }
    blend(g,SCREEN);
    for(int k=0;k<3;k++){
        double a=base*g->p[family+1+k]*.01;
        if(!a)continue;
        if(line){
            P(PATH);for(int i=0;i<=N;i++)P(path[k][i]);
            stroke(g,color,a*.12,4.2);stroke(g,color,a*.30,2.25);
            stroke(g,lights,a*.8,1.17);
            stroke(g,pearly,a*(k==0?.90:k==1?.72:.5),k==0?.74:k==1?.6:.48);
        }else for(int i=1;i<9;i++){
            double v=.5-.5*cos(i*PI/9);
            P(PATH);
            for(int j=0;j<=N;j++)P(mix(path[k][j],path[(k+1)%3][j],v)+path[3+k][j]*4*v*(1-v));
            stroke(g,k==0?lights:color,a*.19*(1-.4*sin(v*PI)),.34);
        }
    }
    if(!line)return;
    for(int j=0;j<3;j++){
        double x=W+32-mod(t*(49+((j*97)%36))+j*172.51+12*sin(j*3.94+t*.86),W+64);
        if(x<=0||x>=W)continue;
        double at=x*N/W;int i=(int)at;
        double y=mix(path[j][i],path[j][i+1],at-i);
        double s=.14+.86*square(.5+.5*sin(j*13.01+t*2.24));
        double a=base*curve(min(x,W-x)/21)*s*g->p[family+1+j]*.01*S(gleams);
        glow(g,0xcefeffba,x,y,12+sound*8,4.8,a);glow(g,0xf3ffffec,x,y,4.5,2.4,a);
        disk(g,0xffffff,x,y,.52+(.22+.78*sound)*.38,a);
    }
}
static void duplex(Genie *g,double t,double h,double open){
    const float *user=g->p+G_U_NOW,*ai=g->p+G_A_NOW;
    double u=curve(user[1]*1.72),a=curve(ai[1]*1.72),second=t*.95+2.68;
    rail(g,t,h,u,a,open*S(glass));
    GRAD(4,0x1ecac9ff,0x19c1d5ff,0x538dddff,0x706fe0ff,0x8c8af7ff,0x9772e0ff,0x6176caff,0x4199c8ff,0x4cddd7ff);
    GRAD(5,0x70fff5ff,0x39f6ffff,0x99c8ffff,0x97a9ffff,0x57d7ffff,0x38fffaff);
    GRAD(6,0xf4ffffff,0xe4ffffff,0xf6ffffff,0xeaeaffff,0xe5edffff,0xc7ffffff,0xfaffffff);
    GRAD(7,0x06f6e2ff,0x06d4ffff,0x2088ffff,0x7190ffff,0x5573ffff,0x00c4ffff,0x35ffebff);
    GRAD(8,0x8f85faff,0xaf77dbff,0xcf679dff,0xec8b9bff,0xffb696ff,0xffaabeff,0xdd78cbff,0xd09dfdff,0xf6be99ff);
    GRAD(9,0xffe7c7ff,0xffa6f0ff,0xff9acaff,0xffc181ff,0xff96daff,0xffb9aaff);
    GRAD(10,0xfbfbffff,0xfff5ffff,0xfffce8ff,0xfffefdff,0xffeeddff,0xfff0f7ff,0xfffaffff);
    GRAD(11,0xfc87d6ff,0xff81c3ff,0xf980beff,0xffae62ff,0xfc75c1ff,0xea87efff,0xffc78cff);
    strands(g,0,t,h,user);strands(g,1,second,h,ai);
    double rest=.31+.18*(1-max(u,a));
    for(int line=0;line<2;line++){
        current(g,0,line,t,user[1],open*mix(rest,1,u));
        current(g,1,line,second,ai[1],open*mix(rest,1,a));
    }
}
static unsigned tint(unsigned a,unsigned b,double q){
    unsigned out=0;
    for(int shift=0;shift<=16;shift+=8)out|=(unsigned)(.5+mix((a>>shift)&255,(b>>shift)&255,q))<<shift;
    return out;
}
static void sparks(Genie *g,double t,double h,double open){
    double glitter=g->p[G_GLITTER],voice=max(g->p[G_U_NOW],g->p[G_A_NOW]);
    if(!glitter)return;
    if(glitter>.001&&S(inner)>0)for(int j=0;j<58;j++){
        double x=398-405*mod(j*.618033+t*(.12+.18*((j*19%53)/53.)),1);
        double y=max(3.2,h)*.77*sin(j*23.19+t*3.8);
        double b=square(square(.5+.5*sin(j*7.14+t*6)));
        double a=unit(glitter*S(inner))*b*(.6+.4*voice);
        glow(g,0xe3ffffbc,x,y,3.9,.99,a);
        disk(g,0xffffff,x,y,.32+.35*b,a);
    }
    double q=curve(.5+g->p[G_A_LIT]-g->p[G_U_LIT]);
    unsigned clr=tint(0xcefaff,0xfff5ed,q),aura=(tint(0x86e8ff,0xffb8e7,q)<<8)|0xa4;
    for(int i=0;i<42;i++){
        double p=mod(i*.61803+t*.093+.022*sin(t*1.55+3.7*i),1),x=W*(1-p);
        double side=i%2?1:-1;
        double y=((4.9+6*(.5+.5*sin(i*13.6)))*sin(PI*p)*side+sin(2*t+i*5))*(1.48+.12*open)+side*h*.98+side*2.1*sin(i*2.7+1.94*t)*open;
        double strength=square(.5+.5*sin(i*5+t*3+.21*sin(i*7+t*2)))*sin(PI*p);
        if(strength<.016)continue;
        double v=unit(glitter*S(outer)*strength*(1.1+open*.05));
        double r=(.21+.36*strength)*(1.66+.2*open)*(.94+.14*sin(i*41.63));
        glow(g,aura,x,y,4.8*r,4.8*r,v);
        if(strength>.51){
            double a=v*curve((strength-.51)/.38);
            glow(g,0xffffffbf,x,y,6*r,.82*r,a);glow(g,0xffffffad,x,y,.75*r,3.25*r,a);
        }
        blend(g,ADD);disk(g,clr,x,y,r,v*.77);blend(g,SCREEN);
    }
}
int genie_draw(Genie *g){
    g->count=0;
    double t=g->p[G_TIME],age=g->p[G_AGE],touch=g->p[G_TOUCH],open=unit(g->p[G_OPEN]);
    double pulse=sin(t*1.55)*.5+.5,h=mix(.95,7,open);
    double strength=S(halo)*mix(.82+.11*pulse,.94,open);
    double move=.022*sin(.68*t)*(1-open);
    gradient(g,0,11,(unsigned[]){0x58f9ebff,0x39f9eeff,0x94fff9ff,0x82d6ffff,0x91baffff,0xcbbafeff,0xd9affcff,0xffd3edff,0xffd1b5ff,0xffefdaff,0xfff1f5ff},
        (double[]){0,.11,.232+move,.37+move,.464+move,.555+move,.66,.747+move,.867+move,.95,1},0);
    gradient(g,1,8,(unsigned[]){0xadfff9ff,0xf7ffffff,0xcff3ffff,0xf5eeffff,0xeee6ffff,0xfff4f6ff,0xfff9f0ff,0xfffdfeff},
        (double[]){0,.185+move,.374+move,.524+move,.635+move,.791+move,.91,1},0);
    blend(g,SCREEN);
    if(strength>.0001){
        gradient(g,12,9,(unsigned[]){0x0ef2e4ff,0x29fff2ff,0x26e2ffff,0x51a8ffff,0x758bffff,0xc584ffff,0xff95d3ff,0xffb395ff,0xffecc7ff},
          (double[]){0,.16,.305,.416,.49,.618,.745,.86,1},0);
        P(HALO);P(h);P(1+open*.35);P(unit(strength/.91));
    }
    double p=mix(pulse,.5,open),diffusion=1+open*.35;
    glow(g,0x31fbff69,74+move*90,0,96,(9+4*p)*diffusion,strength);
    glow(g,0x83abff64,185,0,117,(10+3*(1-p))*diffusion,strength);
    glow(g,0xfc98f76b,270+move*120,0,83,(9+2*p)*diffusion,strength);
    glow(g,0xffa67c44,347,0,60,8*diffusion,strength);
    blend(g,OVER);
    rect(g,0,-h,h*2,mix(.91*S(idle),.63*S(glass),open));
    if(open>.002)duplex(g,g->p[G_MOVING]?g->p[G_MOTION]:0,h,open);
    blend(g,SCREEN);
    double edge=mix(S(idle),S(edge),open);
    rect(g,1,-h,.5,.51*edge);rect(g,1,h-.38,.4,.6*edge);rect(g,1,-.29,.58,.52*(1-open)*edge);
    double a=edge*(.75+.12*pulse)*(1-open);
    glow(g,0xf6ffffc0,W*(.29+.056*sin(t*.62)),0,26,h+1,a);
    glow(g,0xffe4fec9,W*(.775+.03*sin(t*.53)),0,22,h+1.2,a);
    if(open>.0001&&g->p[G_MOVING]&&age<.7){
        double k=S(tap)*open*(1-curve((age-.21)/.49)),xx=touch-age*536;
        glow(g,0xdffeffca,touch,0,48,12+12*exp(-square((age-.16)/.11)),k);
        glow(g,0xedffffce,xx,0,51,11,k);glow(g,0xfffffffe,xx,0,15,3.2,k);
    }
    sparks(g,g->p[G_MOVING]?t:0,h,open);
    P(END);
    return g->count<GENIE_CAPACITY?g->count:0;
}
/* Narrow Composer panels use their original six compact contours. */
int genie_compact(Genie *g,double width,double t,double user,double reply){
    g->count=0;
    if(width<=0||width>10000)return 0;
    for(int k=0;k<6;k++){
        double level=k>=3?reply:user;
        int i=k%3;
        double freq=20+i*3+sin(t*.73+i)*3;
        for(int x=0;x<=width+2;x+=2){
            double u=x/width-.5;
            P((2.1+level*10)*square(max(0,cos(u*PI)))*sin(u*freq+(k>=3?-t:t)+i*2.1));
        }
    }
    return g->count;
}
/* Both the browser and native wheels use cells/ms, including at midnight.
 * Keep snap targets consistent with Math.round for negative half steps. */
void genie_glide(float *out,double from,double target,double velocity,int motion){
    double v=motion?max(-.068,min(.068,velocity)):0;
    if(v>-.003 && v<.003)v=0;
    double goal=target+v*335+.5;
    int cell=(int)goal;
    if(cell>goal)cell--;
    double distance=max(from-cell,cell-from);
    out[0]=cell;
    out[1]=!motion||distance<.001?0:v?
        min(1680,max(230,distance/max(v,-v)*4.3)):min(390,155+distance*38);
    out[2]=v?4.3:3;
}
double genie_ease(double fraction,double power){
    return 1-pow(1-unit(fraction),power);
}
void genie_dial(float *out,double fraction){
    for(int i=-3;i<=3;i++){
        double delta=i-fraction,r=max(delta,-delta),angle=delta*.62;
        *out++=55*sin(angle)/.62;
        *out++=1-.41*min(1,r);
        *out++=max(.05,cos(angle)*(1-.29*min(1,r)));
        *out++=max(0,1-.64*r);
    }
}
#ifdef __wasm__
static float wheel[GENIE_DIAL_FLOATS];
int dial(double fraction){genie_dial(wheel,fraction);return (int)wheel;}
void glide(double from,double target,double velocity,int motion){genie_glide(wheel,from,target,velocity,motion);}
static Genie state;
int start(void){genie_init(&state);return (int)state.p;}
int buffer(void){return (int)state.list;}
int frame(void){return genie_draw(&state);}
void meter(int side,double dt,double sample,double smoothing){
    genie_meter(state.p+(side?G_A_NOW:G_U_NOW),dt,sample,smoothing);
}
int compact(double width,double t,double user,double reply){return genie_compact(&state,width,t,user,reply);}
#endif
