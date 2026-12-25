"""People per church map area, for build-areas.mjs.

    python3 scripts/churches/population.py <dir> <worldpop.tif> <wpp.csv.gz>

Counts the people of WorldPop's 1 km grid inside each area's shape, then sets
every country to its United Nations total for the same year. Writes
<dir>/population.json. Needs rasterio and scipy.

  WorldPop  Global_2015_2030/R2025A/2026/0_Mosaicked/v1/1km_ua/constrained/
            global_pop_2026_CN_1km_R2025A_UA_v1.tif (CC BY 4.0)
  UN        WPP2024_Demographic_Indicators_Medium.csv.gz (CC BY 3.0 IGO)

A populated cell outside every shape goes to the nearest one: the shapes are
simplified and miss some coast.
"""
import csv
import gzip
import json
import sys

import numpy as np
import rasterio

G, RASTER, WPP = sys.argv[1].rstrip('/') + '/', sys.argv[2], sys.argv[3]
YEAR = '2026'
from rasterio.features import rasterize
from rasterio.windows import Window
from scipy import ndimage
grid=json.load(open(G+'grid.json'))['data'];h=json.load(open(G+'hier.json'))
ids=sorted(grid,key=int);idx={k:i+1 for i,k in enumerate(ids)}
shp=[]
for i in range(1,46):
    for f in json.load(open(f'{G}{i}.geojson'))['features']:
        k=str(f['id'])
        if f.get('geometry') and k in idx:
            c=f['geometry']['coordinates'];c=[c] if f['geometry']['type']=='Polygon' else c
            ys=[p[1] for poly in c for p in poly[0]];xs=[p[0] for poly in c for p in poly[0]]
            shp.append(((max(xs)-min(xs))*(max(ys)-min(ys)),min(ys),max(ys),{'type':'MultiPolygon','coordinates':c},idx[k]))
shp.sort(key=lambda s:-s[0]); print('shapes',len(shp),'of',len(ids))
r=rasterio.open(RASTER);W,H=r.width,r.height;pop=np.zeros(len(ids)+1);cells=np.zeros(len(ids)+1,int);
B=1440;O=60;T=r.transform
for y in range(0,H,B):
    a=max(0,y-O);b=min(H,y+B+O);top=84-a/120;bot=84-b/120
    here=[s for s in shp if s[1]<top and s[2]>bot]
    t=rasterio.windows.transform(Window(0,a,W,b-a),T)
    d=r.read(1,window=Window(0,a,W,b-a));d=np.where(d>0,d,0)
    if not d.any(): continue
    lab=np.zeros((b-a,W),np.int32)
    if here:
        rasterize([(s[3],s[4]) for s in here],out=lab,transform=t)
        # areas smaller than a cell still take the cells they touch
        have=np.bincount(lab.ravel(),minlength=len(ids)+1)>0
        tiny=[(s[3],s[4]) for s in here if not have[s[4]]]
        if tiny: rasterize(tiny,out=lab,transform=t,all_touched=True)
        gap=(lab==0)&(d>0)
        fills=[]
        for x in range(0,W,5400):
            x0=max(0,x-O);x1=min(W,x+5400+O);L=lab[:,x0:x1]
            g=gap[:,x0:x1]
            if not g.any() or not L.any(): continue
            dist,(iy,ix)=ndimage.distance_transform_edt(L==0,return_indices=True)
            m=g&(dist<=O);m[:,:x-x0]=False;m[:,x-x0+5400:]=False
            yy,xx=np.nonzero(m); vals=L[iy[yy,xx],ix[yy,xx]]
            fills.append((yy,xx+x0,vals))
        for yy,xx,v in fills: lab[yy,xx]=v
    s=slice(y-a,y-a+min(B,H-y));L=lab[s];D=d[s]
    pop+=np.bincount(L.ravel(),D.ravel(),minlength=len(ids)+1);cells+=np.bincount(L.ravel(),minlength=len(ids)+1)
    
print('total',pop.sum()/1e9,'unassigned M',pop[0]/1e6)

# --- each country to its UN total -------------------------------------------
un = {}
with gzip.open(WPP, 'rt', encoding='utf-8-sig') as f:
    for row in csv.DictReader(f):
        if row['Time'] == YEAR and row['LocTypeName'] == 'Country/Area':
            un[row['ISO2_code']] = float(row['TPopulation1July']) * 1000

# The UN counts the island of Cyprus as one.
CYPRUS = {'Cyprus', 'Northern Cyprus', 'Akrotiri and Dhekelia'}
# Research stations only; the older table gave them five million people.
EMPTY = {'TF'}


def country(k):
    name = h[k].get('n0') or h[k]['n']
    return 'CY' if name in CYPRUS else (h[k].get('c') or name)


def listed(k):
    return float(str(grid[k]['population']).replace(',', '') or 0)


counted = {}
older = {}
for k in ids:
    c = country(k)
    counted[c] = counted.get(c, 0) + pop[idx[k]]
    older[c] = older.get(c, 0) + listed(k)

out = {}
for k in ids:
    c = country(k)
    if c in EMPTY:
        value = 0
    elif c not in un:
        value = listed(k)
    elif counted[c] and 1 / 3 < un[c] / counted[c] < 3:
        value = pop[idx[k]] * un[c] / counted[c]
    else:
        # Atolls the grid or the shapes miss: the older table's shares.
        value = listed(k) * un[c] / older[c]
        print('older shares:', h[k]['n'])
    step = 100 if value >= 1000 else 10
    out[k] = int(round(value / step) * step)
json.dump(out, open(G + 'population.json', 'w'))
print(f"{sum(out.values()):,} people in {len(out):,} areas")
