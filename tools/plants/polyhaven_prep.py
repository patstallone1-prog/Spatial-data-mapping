# The flowering plants fitted: 512 px pictures with the cut-out in the colour's alpha.
import json,os,sys,urllib.request as U
from PIL import Image
src,out=sys.argv[1],sys.argv[2]
for m in sorted(x for x in os.listdir(src) if os.path.isdir(f"{src}/{x}")):
    g=json.load(open(f"{src}/{m}/{m}.gltf")); F=json.load(open(f"{src}/{m}.files.json")); os.makedirs(f"{out}/{m}/textures",exist_ok=True)
    a=None
    if "Alpha" in F:
        p=f"{src}/{m}/alpha.png"; one=F["Alpha"]["1k"]; u=(one.get("jpg") or one["png"])["url"]; assert u.startswith("https://dl.polyhaven.org/")
        if not os.path.exists(p): open(p,"wb").write(U.urlopen(U.Request(u,headers={"User-Agent":"asset-fetch/1.0"}),timeout=120).read())
        a=Image.open(p).convert("L").resize((512,512),Image.LANCZOS)
    im=[]
    for i in g["images"]:
        k="diff" if "_diff_" in i["uri"] else "nor" if "_nor_" in i["uri"] else "arm"; x=Image.open(f"{src}/{m}/{i['uri']}").convert("RGB").resize((512,512),Image.LANCZOS)
        if k=="diff" and a is not None: x=x.convert("RGBA"); x.putalpha(a); p=f"textures/{m}_diff.png"; x.save(f"{out}/{m}/{p}",optimize=True)
        else: p=f"textures/{m}_{k}.jpg"; x.save(f"{out}/{m}/{p}",quality=80)
        im.append({"uri":p,"name":f"{m}_{k}"})
    g["images"]=im
    for t in g["materials"]:
        if a is not None: t["alphaMode"]="MASK"; t["alphaCutoff"]=.45
    for b in g["buffers"]:
        if not os.path.exists(f"{out}/{m}/{b['uri']}"): os.link(f"{src}/{m}/{b['uri']}",f"{out}/{m}/{b['uri']}")
    json.dump(g,open(f"{out}/{m}/{m}.gltf","w")); print(m,a is not None)
