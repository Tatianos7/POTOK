"""Historical draft renderer only; schematic diagrams were rejected for the catalog.
Use --output outside public/ so it cannot overwrite approved illustrations.
Two posture panels: equipment in gray, far-side limbs in muted slate, near-side
limbs in navy, movement or resistance in rose. Not an anatomy overlay.
"""
from pathlib import Path
import argparse
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[3]
parser = argparse.ArgumentParser(description="Render historical schematics to a separate review directory")
parser.add_argument("--output", required=True, type=Path)
output = parser.parse_args().output.resolve()
if output == ROOT / "public" or (ROOT / "public") in output.parents:
    parser.error("Cannot overwrite released catalog assets in public/")

S = 3
W,H = 240,196
NAVY='#354c60'; FAR='#a7b3bd'; PINK='#d94c68'; EQUIP='#778b9c'; BACK='#f5f8fa'
FONTS = ['/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf','/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf']
def font(size, bold=False):
    return ImageFont.truetype(FONTS[0 if bold else 1], size*S)

# head, torso, far arm, near arm, far leg, near leg; feet end points included.
def p(h,t,a,b,c,d,eq=(),arrow=None):
    return dict(head=h,torso=t,arms=(a,b),legs=(c,d),eq=eq,arrow=arrow)
def line(a,b,*rest): return ('line',[a,b,*rest])
def rect(a,b): return ('rect',[a,b])
def ball(a,r): return ('ball',[a,r])
def band(a,b): return ('band',[a,b])

layouts = {}
def add(category,id,a,b,labels=('Старт','Усилие')):
    layouts[(category,id)] = (a,b,labels)

# Bench hip thrust: shoulders rest on bench, foot contact retained; hip rises, bar moves with pelvis.
eq=(rect((42,83),(98,94)),line((49,94),(49,157)),line((91,94),(91,157)))
add('legs','barbell_hip_thrust',
 p((41,67),[(62,82),(112,131)],[(61,83),(106,119)],[(64,85),(119,121)],[(112,132),(156,113),(169,156),(184,156)],[(112,132),(160,111),(174,158),(189,158)],eq+(ball((115,126),18),)),
 p((41,67),[(62,82),(122,84)],[(62,82),(117,75)],[(64,82),(128,80)],[(122,84),(164,91),(166,156),(182,156)],[(122,84),(169,88),(173,158),(189,158)],eq+(ball((125,79),18),),((112,133),(125,91))))
# Side-lying clamshell front-oblique view: hip and foot stay fixed, upper knee opens.
add('legs','side_lying_clamshell',
 p((31,129),[(49,144),(104,144)],[(49,144),(27,154)],[(51,142),(71,155)],[(104,147),(148,118),(173,155),(182,155)],[(104,141),(148,112),(173,151),(182,155)]),
 p((31,129),[(49,144),(104,144)],[(49,144),(27,154)],[(51,142),(71,155)],[(104,147),(148,118),(173,155),(182,155)],[(104,141),(139,69),(173,151),(182,155)],arrow=((148,111),(139,73))))
add('legs','side_lying_hip_abduction',
 p((30,131),[(48,144),(105,145)],[(48,144),(25,154)],[(51,142),(76,151)],[(105,148),(151,153),(194,153),(204,153)],[(105,140),(151,142),(194,142),(204,142)]),
 p((30,131),[(48,144),(105,145)],[(48,144),(25,154)],[(51,142),(76,151)],[(105,148),(151,153),(194,153),(204,153)],[(105,140),(146,116),(184,87),(194,87)],arrow=((185,137),(183,91))))
add('legs','side_lying_hip_adduction',
 p((30,131),[(48,144),(105,145)],[(48,144),(25,154)],[(51,142),(76,151)],[(105,140),(146,99),(171,150),(184,150)],[(105,148),(153,153),(197,153),(207,153)]),
 p((30,131),[(48,144),(105,145)],[(48,144),(25,154)],[(51,142),(76,151)],[(105,140),(146,99),(171,150),(184,150)],[(105,148),(153,136),(197,125),(207,125)],arrow=((199,152),(199,127))))
# Front views standing with bilateral arms and thighs.
add('legs','standing_band_hip_abduction',
 p((116,41),[(116,58),(116,103)],[(105,61),(84,91),(63,76)],[(128,61),(151,93),(155,110)],[(108,104),(103,133),(104,155),(92,157)],[(124,104),(130,133),(132,155),(144,157)],(line((61,69),(61,156)),band((104,142),(132,142)))),
 p((116,41),[(116,58),(116,103)],[(105,61),(84,91),(63,76)],[(128,61),(151,93),(155,110)],[(108,104),(103,133),(104,155),(92,157)],[(124,104),(150,126),(179,145),(190,148)],(line((61,69),(61,156)),band((104,142),(170,140))),((133,150),(176,144))))
# Ball curl: head/shoulders on mat, heels resting on ball.
add('legs','stability_ball_hamstring_curl',
 p((29,147),[(49,146),(104,112)],[(50,146),(91,153)],[(50,146),(97,155)],[(104,112),(147,110),(191,105),(204,105)],[(104,112),(148,108),(191,103),(205,103)],(ball((197,130),27),)),
 p((29,147),[(49,146),(99,89)],[(50,146),(91,153)],[(50,146),(97,155)],[(99,89),(133,57),(155,103),(168,106)],[(99,89),(136,57),(160,103),(174,106)],(ball((165,130),27),),((194,102),(158,102))))
# Seated machine curl; pivot anchored at knee, pad tracks lower leg.
machine=(rect((73,105),(125,116)),line((77,111),(77,158)),rect((64,62),(76,110)),line((135,108),(135,158)))
add('legs','seated_machine_leg_curl',
 p((85,40),[(86,56),(91,103)],[(87,58),(116,83),(135,91)],[(89,58),(114,91),(134,91)],[(91,103),(137,105),(185,106),(197,109)],[(91,103),(139,107),(185,110),(198,113)],machine+(line((138,108),(181,117)),ball((182,116),7))),
 p((85,40),[(86,56),(91,103)],[(87,58),(116,83),(135,91)],[(89,58),(114,91),(134,91)],[(91,103),(137,105),(115,147),(128,150)],[(91,103),(139,107),(118,150),(131,153)],machine+(line((138,108),(119,154)),ball((119,154),7)),((182,115),(125,149))))
add('legs','standing_band_hamstring_curl',
 p((104,41),[(104,58),(104,99)],[(101,60),(116,79),(155,78)],[(104,61),(125,86),(154,80)],[(100,99),(98,130),(100,155),(113,157)],[(109,100),(111,130),(110,155),(123,157)],(line((157,72),(157,157)),band((99,145),(110,145)))),
 p((104,41),[(104,58),(104,99)],[(101,60),(116,79),(155,78)],[(104,61),(125,86),(154,80)],[(100,99),(98,130),(100,155),(113,157)],[(109,100),(110,130),(77,107),(67,106)],(line((157,72),(157,157)),band((99,145),(79,109))),((111,150),(79,110))))
# Loaded seated calf raise: knee pad and raised foot platform, heel rises around forefoot.
calf_machine=(rect((67,106),(117,114)),line((75,113),(75,158)),rect((147,149),(192,158)),line((180,149),(180,158)))
add('legs','seated_machine_calf_raise',
 p((85,40),[(86,56),(91,103)],[(87,58),(112,86),(145,87)],[(89,58),(114,91),(145,91)],[(91,103),(139,103),(141,147),(164,149)],[(91,103),(143,107),(144,150),(166,149)],calf_machine+(rect((127,92),(154,100)),line((151,94),(182,137)))),
 p((85,38),[(86,54),(91,101)],[(87,56),(112,84),(145,84)],[(89,56),(114,89),(145,89)],[(91,101),(140,96),(150,135),(164,149)],[(91,101),(143,100),(153,137),(166,149)],calf_machine+(rect((127,85),(157,93)),line((154,89),(182,137))),((142,150),(151,137))))
# Pallof viewed slightly from front: lateral cable stays at chest height, press arms forward.
cable=(line((29,37),(29,155)),ball((29,77),5))
add('abs','standing_pallof_press',
 p((115,41),[(115,58),(115,103)],[(105,59),(103,80),(131,77)],[(125,59),(135,82),(131,77)],[(108,103),(99,129),(97,155),(86,157)],[(123,103),(134,129),(137,155),(148,157)],cable+(band((29,77),(131,77)),)),
 p((115,41),[(115,58),(115,103)],[(105,59),(135,70),(171,77)],[(125,59),(150,70),(172,77)],[(108,103),(99,129),(97,155),(86,157)],[(123,103),(134,129),(137,155),(148,157)],cable+(band((29,77),(172,77)),),((134,64),(171,64))))
add('abs','supine_single_leg_abdominal_press',
 p((30,139),[(49,146),(105,146)],[(49,146),(90,152)],[(50,145),(78,125),(111,109)],[(105,147),(147,112),(174,156),(187,156)],[(105,142),(106,101),(149,101),(159,101)]),
 p((30,139),[(49,146),(105,146)],[(49,146),(90,152)],[(50,145),(77,124),(106,101)],[(105,147),(147,112),(174,156),(187,156)],[(105,142),(106,101),(149,101),(159,101)],arrow=((87,119),(104,103))), ('Подготовка','Удержание'))
# External rotation viewed from above chest/front with elbow anchored.
add('shoulders','cable_rotator_cuff_external_rotation',
 p((117,42),[(117,61),(117,103)],[(106,61),(101,96),(120,97)],[(128,61),(135,94),(137,113)],[(108,103),(101,132),(100,154),(90,156)],[(125,103),(132,132),(135,154),(145,156)],(line((34,49),(34,155)),band((34,97),(120,97)))),
 p((117,42),[(117,61),(117,103)],[(106,61),(101,96),(67,96)],[(128,61),(135,94),(137,113)],[(108,103),(101,132),(100,154),(90,156)],[(125,103),(132,132),(135,154),(145,156)],(line((34,49),(34,155)),band((34,97),(67,96))),((120,86),(69,86))))
add('shoulders','standing_band_pull_apart',
 p((117,42),[(117,60),(117,103)],[(105,61),(110,77),(111,81)],[(129,61),(124,77),(123,81)],[(109,103),(104,130),(104,154),(92,156)],[(125,103),(130,130),(130,154),(142,156)],(band((111,81),(123,81)),)),
 p((117,42),[(117,60),(117,103)],[(105,61),(80,68),(47,69)],[(129,61),(154,68),(187,69)],[(109,103),(104,130),(104,154),(92,156)],[(125,103),(130,130),(130,154),(142,156)],(band((47,69),(187,69)),),((124,83),(185,83))))
# High row side profile: hands toward shoulders, elbows behind, cable toward anchor.
add('back','standing_cable_high_row',
 p((104,42),[(104,61),(103,102)],[(104,61),(145,68),(181,68)],[(105,63),(145,73),(181,73)],[(100,102),(98,130),(96,155),(110,157)],[(107,102),(110,130),(112,155),(126,157)],(line((208,38),(208,155)),band((208,70),(181,70)))),
 p((104,42),[(104,61),(103,102)],[(104,61),(75,69),(112,68)],[(105,63),(78,73),(115,73)],[(100,102),(98,130),(96,155),(110,157)],[(107,102),(110,130),(112,155),(126,157)],(line((208,38),(208,155)),band((208,70),(115,70))),((178,83),(117,83))))
add('arms','dumbbell_reverse_curl',
 p((109,41),[(109,59),(109,104)],[(103,61),(100,89),(105,117)],[(114,61),(118,90),(120,119)],[(103,104),(102,130),(100,155),(113,156)],[(115,104),(120,130),(122,155),(134,156)],(rect((96,112),(113,122)),rect((113,115),(128,124)))),
 p((109,41),[(109,59),(109,104)],[(103,61),(100,89),(129,70)],[(114,61),(118,90),(147,71)],[(103,104),(102,130),(100,155),(113,156)],[(115,104),(120,130),(122,155),(134,156)],(rect((120,65),(136,76)),rect((140,66),(154,77))),((122,117),(145,76))))
# Bent-knee push-up side profile, feet and knees stay on mat, shoulder lowers.
add('chest','bent_knee_pushup',
 p((185,70),[(168,83),(109,113)],[(165,83),(174,118),(173,154)],[(169,85),(180,121),(180,155)],[(109,113),(67,150),(49,124),(35,125)],[(109,113),(72,154),(50,129),(37,129)]),
 p((190,123),[(173,131),(109,141)],[(170,131),(148,118),(173,154)],[(174,133),(152,122),(180,155)],[(109,141),(67,150),(49,124),(35,125)],[(109,141),(72,154),(50,129),(37,129)],arrow=((185,83),(186,121))))

def render_pose(im, offset, pose):
    draw=ImageDraw.Draw(im)
    def xy(pt): return ((pt[0]+offset)*S,(pt[1]+22)*S)
    def stroke(points,col,width):
        pts=[xy(x) for x in points]; draw.line(pts,fill=col,width=width*S,joint='curve')
        for x,y in pts:
            r=width*S//2; draw.ellipse((x-r,y-r,x+r,y+r),fill=col)
    draw.rounded_rectangle((offset*S+4*S,26*S,(offset+W-4)*S,(H-2)*S),radius=15*S,fill=BACK)
    stroke([(19,159),(221,159)],'#c9d4db',2)
    for typ,pts in pose['eq']:
        if typ=='ball':
            (x,y),r=pts; x,y=xy((x,y)); rr=r*S
            draw.ellipse((x-rr,y-rr,x+rr,y+rr),fill='#dce5eb',outline=EQUIP,width=2*S)
        elif typ=='rect':
            draw.rounded_rectangle((xy(pts[0]),xy(pts[1])),radius=2*S,fill=EQUIP)
        else:
            stroke(pts,PINK if typ=='band' else EQUIP,3 if typ=='band' else 5)
    stroke(pose['legs'][0],FAR,11)
    stroke(pose['arms'][0],FAR,9)
    stroke(pose['torso'],NAVY,20)
    stroke(pose['legs'][1],NAVY,12)
    stroke(pose['arms'][1],NAVY,10)
    x,y=xy(pose['head']); r=12*S
    draw.ellipse((x-r,y-r,x+r,y+r),fill='#e8bd9e',outline=NAVY,width=2*S)
    if pose['arrow']:
        import math
        a,b=pose['arrow']; stroke([a,b],PINK,2)
        theta=math.atan2(b[1]-a[1],b[0]-a[0])
        draw.polygon([xy(b),xy((b[0]-8*math.cos(theta-.45),b[1]-8*math.sin(theta-.45))),xy((b[0]-8*math.cos(theta+.45),b[1]-8*math.sin(theta+.45)))],fill=PINK)

for (category,id),(a,b,labels) in layouts.items():
    img=Image.new('RGB',(W*2*S,H*S),'white')
    d=ImageDraw.Draw(img)
    for i,pose in enumerate((a,b)):
        offset=i*W
        render_pose(img,offset,pose)
        d.text(((offset+W//2)*S,13*S),labels[i],font=font(13,True),anchor='mm',fill=NAVY)
    dest=output/category/(id+'.png')
    dest.parent.mkdir(parents=True,exist_ok=True)
    img.resize((W*2*2,H*2),Image.Resampling.LANCZOS).save(dest,optimize=True)
print(f'Rendered {len(layouts)} original diagrams')
