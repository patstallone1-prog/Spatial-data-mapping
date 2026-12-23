import json,os,sys,urllib.request as U
from concurrent.futures import ThreadPoolExecutor as X
root=sys.argv[1]; H={"User-Agent":"asset-fetch/1.0"}
def get(u): return U.urlopen(U.Request(u,headers=H),timeout=180).read()
def one(m):
    f=json.loads(get(f"https://api.polyhaven.com/files/{m}")); d=f"{root}/{m}"; os.makedirs(d,exist_ok=True)
    json.dump(f,open(f"{d}.files.json","w")); g=f["gltf"]["1k"]["gltf"]; n=0
    for name,u in [(f"{m}.gltf",g["url"])]+[(k,v["url"]) for k,v in g["include"].items()]:
        p=os.path.join(d,name); assert os.path.realpath(p).startswith(os.path.realpath(d)); assert u.startswith("https://dl.polyhaven.org/"),u
        os.makedirs(os.path.dirname(p),exist_ok=True); b=get(u); n+=len(b); open(p,"wb").write(b)
    G=json.load(open(f"{d}/{m}.gltf")); return m,n,[x.get("name") for x in G["nodes"]],[(x["name"],x.get("alphaMode")) for x in G["materials"]],[i["uri"] for i in G["images"]],[k for k in f if "lpha" in k]
for r in X(3).map(one,sys.argv[2:]): print(r)
