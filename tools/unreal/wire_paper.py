"""The street's wires on paper (docs/209): the shader text of overhead_wire.py itself, run on the processor over a street of them,
beside solid tubes of 2.6 cm as they were. Eight frames from a car at 65 km/h, 800 x 450 (half resolution), 90 degrees across.

    python tools/unreal/wire_paper.py <folder>      also a picture there: above as they were, below as they are
"""

from __future__ import annotations

import re
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import overhead_wire as w  # noqa: E402


def cpp(text: str) -> str:

    text = re.sub(r"float([234])\(", r"f\1(", text)
    return re.sub(r"(?<![\w.])(\d+\.\d+|\d+e-\d+|\d+\.)(?![\w.])", r"\1f", text)


CODE = r"""
#include <cmath>
#include <cstdio>
#include <vector>
#include <algorithm>
#include <cstdlib>
using std::abs;   // (without it Linux takes the whole numbers' abs, and every width is nothing divided by nothing)
typedef float float2 __attribute__((ext_vector_type(2))); typedef float float3 __attribute__((ext_vector_type(3))); typedef float float4 __attribute__((ext_vector_type(4)));
static float2 f2(float a,float b){float2 r={a,b};return r;} static float3 f3(float a,float b,float c){float3 r={a,b,c};return r;}
static float4 f4(float a,float b,float c,float d){float4 r={a,b,c,d};return r;} static float4 f4(float3 a,float d){float4 r={a.x,a.y,a.z,d};return r;}
static float dot(float2 a,float2 b){return a.x*b.x+a.y*b.y;} static float dot(float3 a,float3 b){return a.x*b.x+a.y*b.y+a.z*b.z;}
template<class T> static float length(T a){return sqrtf(dot(a,a));} static float3 normalize(float3 a){return a/length(a);}
static float3 cross(float3 a,float3 b){return f3(a.y*b.z-a.z*b.y,a.z*b.x-a.x*b.z,a.x*b.y-a.y*b.x);}
static float min(float a,float b){return fminf(a,b);} static float max(float a,float b){return fmaxf(a,b);}
static float4 max(float4 a,float b){return f4(max(a.x,b),max(a.y,b),max(a.z,b),max(a.w,b));} static float saturate(float a){return min(max(a,0.f),1.f);}
struct M { float m[4][4]; const float* operator[](int i) const {return m[i];} };
static float4 mul(float4 v,const M& a){float4 r;for(int j=0;j<4;++j)r[j]=v.x*a.m[0][j]+v.y*a.m[1][j]+v.z*a.m[2][j]+v.w*a.m[3][j];return r;}
struct { M TranslatedWorldToClip, ViewToClip; float4 ViewSizeAndInvSize; } ResolvedView;
struct { } Parameters; template<class T> static float3 TransformLocalVectorToWorld(T,float3 a){return a;}
static float3 corner(float2 UV,float3 P,float3& Mid){ CORNER }
static float3 DX,DY; static float3 ddx(float3){return DX;} static float3 ddy(float3){return DY;}
static float share(float3 Mid,float3 P){ const float Weight=1.f; SHARE }
static float2 fold(float3 w){ float s=abs(w.x)+abs(w.y)+abs(w.z); w/=s; float2 f=f2(w.x,w.y); if(w.z<0)f=f2((1-abs(w.y))*(w.x<0?-1:1),(1-abs(w.x))*(w.y<0?-1:1)); f=f*.5f+.5f;
  for(int i=0;i<2;++i)f[i]=roundf(f[i]*2048)/2048; return f; }
int main(){
  const int W=800,H=450; ResolvedView.ViewSizeAndInvSize=f4(W,H,1.f/W,1.f/H);
  const float hx=1.f, hy=float(W)/H;   // (90 degrees across)
  float worst=0,sum=0; int n=0;
  for(int frame=0;frame<8;++frame){
    float3 eye=f3(-60.f*frame,0,150), F=normalize(f3(-1,.12f,.18f)), R=normalize(cross(f3(0,0,1),F)), U=cross(F,R);
    float jx=(frame*5%8/8.f-.5f)*2/W, jy=(frame*3%8/8.f-.5f)*2/H;     // (the smoothing's own shake)
    M v={{{0}}}; v.m[0][0]=hx;v.m[1][1]=hy; ResolvedView.ViewToClip=v;
    M c; for(int i=0;i<3;++i){c.m[i][0]=R[i]*hx+F[i]*jx;c.m[i][1]=U[i]*hy+F[i]*jy;c.m[i][2]=0;c.m[i][3]=F[i];} for(int j=0;j<4;++j)c.m[3][j]=j==2?10:0; ResolvedView.TranslatedWorldToClip=c;
    std::vector<float> sky[2]={std::vector<float>(W*H,1.f),std::vector<float>(W*H,1.f)};
    auto tube=[&](float3 a,float3 b){
      float3 way=normalize(b-a), side=normalize(cross(f3(0,0,1),way)), over=cross(way,side), ring[3];
      for(int k=0;k<3;++k){float t=k*2*M_PI/3; ring[k]=side*cosf(t)+over*sinf(t);}
      for(int k=0;k<3;++k) for(int half=0;half<2;++half){
        float3 p=ring[k],q=ring[(k+1)%3]; float3 e[3]={half?a:a,b,b},r[3]={p,half?q:q,p}; if(half){e[0]=a;r[0]=p;e[1]=a;r[1]=q;e[2]=b;r[2]=q;}
        for(int wide=0;wide<2;++wide){
          float3 P[3],Mid[3]; float4 C[3]; bool off=false;
          for(int i=0;i<3;++i){ P[i]=e[i]+r[i]*1.3f-eye; if(wide)P[i]+=corner(fold(r[i]),P[i],Mid[i]); C[i]=mul(f4(P[i],1),c); off|=C[i].w<20; }
          if(off)continue;
          if(wide&&frame) for(int i=0;i<3;++i){ float3 wm, was=e[i]+r[i]*1.3f-(eye-f3(-60,0,0)); was+=corner(fold(r[i]),was,wm);
            auto px=[&](float3 a){float4 q=mul(f4(a,1),c);return f2(q.x/q.w*W/2,q.y/q.w*H/2);}; float4 q=mul(f4(was,1),c); if(q.w<20||C[i].w<500)continue;
            float2 d=(px(P[i])-px(was))-(px(Mid[i])-px(wm)); float2 at=px(P[i]); if(abs(at.x)<W/2&&abs(at.y)<H/2){float l=length(d); worst=max(worst,l); sum+=l; ++n;} }
          if(dot(cross(P[1]-P[0],P[2]-P[0]),P[0])*(dot(cross(P[1]-P[0],P[2]-P[0]),p+q)>0?1:-1)>=0)continue;   // (its far side)
          float2 s[3]; for(int i=0;i<3;++i)s[i]=f2((C[i].x/C[i].w*.5f+.5f)*W,(.5f-C[i].y/C[i].w*.5f)*H);
          float A=(s[1].x-s[0].x)*(s[2].y-s[0].y)-(s[1].y-s[0].y)*(s[2].x-s[0].x); if(abs(A)<1e-9f)continue;
          int x0=std::max(0,(int)std::min({s[0].x,s[1].x,s[2].x})-1),x1=std::min(W-1,(int)std::max({s[0].x,s[1].x,s[2].x})+1),y0=std::max(0,(int)std::min({s[0].y,s[1].y,s[2].y})-1),y1=std::min(H-1,(int)std::max({s[0].y,s[1].y,s[2].y})+1);
          auto at=[&](float x,float y,float3& pos,float3& mid){ float l[3]; bool in=true;
            for(int i=0;i<3;++i){float2 m=s[(i+1)%3],n=s[(i+2)%3]; l[i]=((n.x-m.x)*(y-m.y)-(n.y-m.y)*(x-m.x))/A; in&=l[i]>=0; }
            float z=0; pos=mid=f3(0,0,0); for(int i=0;i<3;++i){float g=l[i]/C[i].w; z+=g; pos+=P[i]*g; if(wide)mid+=Mid[i]*g;} pos/=z; mid/=z; return in; };
          for(int y=y0;y<=y1;++y)for(int x=x0;x<=x1;++x){ float3 pos,mid,m2,t; if(!at(x+.5f,y+.5f,pos,mid))continue; float& S=sky[wide][y*W+x];
            if(!wide){S=0;continue;}
            at((x^1)+.5f,y+.5f,t,m2); DX=(m2-mid)*(x&1?-1.f:1.f); at(x+.5f,(y^1)+.5f,t,m2); DY=(m2-mid)*(y&1?-1.f:1.f);
            S*=1-share(mid,pos); } } } };
    // Two pairs down the street sagging between poles 30 m apart, and one over it at each.
    for(float y:{-700.f,-640.f,250.f,310.f}) for(int s=0;s<8;++s) for(int i=0;i<10;++i){ auto z=[](float t){return 620-240*t*(1-t);}; tube(f3(-600-3000.f*s-300*i,y,z(i/10.f)),f3(-600-3000.f*s-300*(i+1),y,z((i+1)/10.f))); }
    for(int s=0;s<7;++s) tube(f3(-2400-3000.f*s,-900,680),f3(-2400-3000.f*s,900,640));
    for(int k=0;k<2;++k){ char n[64]; sprintf(n,"%s%d.ink",k?"now":"was",frame); FILE*f=fopen(n,"wb"); fwrite(sky[k].data(),4,W*H,f); fclose(f); }
  }
  printf("%f %f",sum/n,worst); }
"""


def run(out: Path) -> dict:
    """{was, now: {street, over: (uneven, holes), ink: a frame}, motion: (mean, worst) in pixels}"""
    out.mkdir(parents=True, exist_ok=True)
    (out / "wire.cpp").write_text("#include <cstring>\n" + CODE.replace("CORNER", cpp(w.CORNER_HLSL)).replace("SHARE", cpp(w.SHARE_HLSL)))
    subprocess.run(["clang++", "-std=c++17", "-O2", "-w", "-o", str(out / "wire"), str(out / "wire.cpp")], check=True)
    said = subprocess.run([str(out / "wire")], cwd=out, check=True, capture_output=True, text=True).stdout.split()
    done = {"motion": (float(said[0]), float(said[1]))}
    for k in ("was", "now"):
        ink = np.stack([1 - np.fromfile(out / f"{k}{i}.ink", np.float32).reshape(450, 800) for i in range(8)])
        done[k] = {"ink": ink.sum((1, 2))}
        # The pair on the left row by row, the wire over the street column by column: how far each one's ink is from its neighbours' mean.
        for what, lines in (("street", ink[:, 60:200, 150:425].sum(2)), ("over", ink[:, 190:225, 300:372].sum(1))):
            near = np.stack([np.convolve(f, np.ones(9) / 9, "same") for f in lines])[:, 5:-5]
            line, near = lines[:, 5:-5][near > .05], near[near > .05]
            done[k][what] = (float(np.abs(line / near - 1).mean()), float((line < .5 * near).mean()))
    return done


if __name__ == "__main__":
    to = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(tempfile.mkdtemp())
    got = run(to)
    for k in ("was", "now"):
        print(f"{k}: " + "; ".join(f"{name} {100 * got[k][key][0]:.0f} % uneven, {100 * got[k][key][1]:.0f} % holes"
                                   for key, name in (("street", "the pair along the street"), ("over", "the wire over it"))) + f"; ink {got[k]['ink'].mean():.0f}")
    print("a corner's motion against its wire's middle's: mean {:.3f}, worst {:.3f} of a pixel".format(*got["motion"]))
    from PIL import Image
    both = Image.new("L", (1600, 1000))
    for n, k in enumerate(("was", "now")):
        seen = np.fromfile(to / f"{k}4.ink", np.float32).reshape(450, 800)
        both.paste(Image.fromarray((30 + 190 * seen).astype(np.uint8)).resize((1600, 900), 0).crop((0, 0, 1600, 500)), (0, 500 * n))
    both.save(to / "wires.png")
