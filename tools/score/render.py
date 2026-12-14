"""Render the original Seven Nights score. No samples, network or sound bank.
Run with Python 3, NumPy, SciPy and FFmpeg. Outputs to a supplied directory so
a collaborator's local recordings can never be overwritten by a routine build.
"""
from pathlib import Path
import argparse
import subprocess
import numpy as np
from scipy import signal

SR = 32000
TAU = 2 * np.pi
TRACKS = {
    # bpm, bars, average stereo level (dBFS). Leave plenty of headroom for cues.
    "shift":    (88, 24, -22.5),
    "closing":  (74, 20, -25.5),
    "outage":   (60, 16, -29),
    "chase":    (142, 24, -20),
    "armed":    (116, 16, -19),
    "boss":     (136, 24, -19.5),
    "escape":   (124, 16, -19.5),
}


def hz(note):
    return 440 * 2**((note - 69) / 12)


def filter_band(wave, lo, hi):
    return signal.sosfilt(signal.butter(2, [lo, hi], 'bandpass', fs=SR, output='sos'), wave)


class Record:
    def __init__(self, title):
        self.name = title
        bpm, self.bars, self.target = TRACKS[title]
        self.beat = 60/bpm
        self.frames = round(self.beat*4*self.bars*SR)
        self.out = np.zeros((self.frames, 2), dtype='float64')
        self.rng = np.random.default_rng(6708 + list(TRACKS).index(title))
        self.room = np.zeros_like(self.out)

    def mix(self, beat, wave, gain, pan=0, send=.17):
        start = round(beat*self.beat*SR) % self.frames
        wave[:min(len(wave), 60)] *= np.linspace(0, 1, min(len(wave), 60))
        tail = min(len(wave), int(.035*SR))
        wave[-tail:] *= np.linspace(1, 0, tail)
        stereo = gain*wave[:, None]*np.sqrt(np.array([1-pan, 1+pan])*.5)
        stop = min(start+len(wave), self.frames)
        for dest, scale in [(self.out, 1), (self.room, send)]:
            dest[start:stop] += stereo[:stop-start]*scale
            if len(wave) > stop-start:
                dest[:len(wave)-(stop-start)] += stereo[stop-start:]*scale

    def play(self, inst, beat, key, length, level, pan=0):
        # Give a played note a small human offset, preserving the downbeat of the kit.
        beat += self.rng.normal(0, .006)
        f = hz(key + self.rng.normal(0, .013))
        dur = length*self.beat
        tail = .85 if inst in ['bell', 'ep', 'organ'] else .22
        t = np.arange(round(SR*(dur+tail)))/SR
        p = TAU*f*t
        release = np.exp(-6*np.maximum(0, t-dur)/tail)
        env = (1-np.exp(-290*t))*release
        send = .19
        if inst == 'ep':
            # Felt mallet, slightly bent harmonics and a tine on the attack.
            v = np.sin(p+.62*np.sin(2*p)*np.exp(-9*t))
            v += .23*np.sin(2.006*p)*np.exp(-2.9*t)+.065*np.sin(6.95*p)*np.exp(-10*t)
            v *= np.exp(-1.95*t)*(1+.065*np.sin(26*t))
        elif inst == 'bell':
            v = sum(g*np.sin(p*k)*np.exp(-t*r) for k, g, r in
                    [(1, .76, 2.1), (2.06, .35, 3.1), (3.91, .09, 2.7), (5.54, .06, 5)])
            send = .48
        elif inst == 'bass':
            v = np.sin(p+.22*np.sin(p)*np.exp(-5*t))+.21*np.sin(2*p)+.07*np.sin(3*p)
            v *= np.exp(-1.6*t)
            v += .026*filter_band(self.rng.normal(size=t.size), 650, 1440)*np.exp(-31*t)
            send = .02
        elif inst == 'pluck':
            v = sum(np.sin(p*k+.03*k)*np.exp(-(2.7+1.65*k)*t)/k for k in range(1, 9))
            v += .12*np.sin(p*1.006)*np.exp(-4*t)
            v = np.tanh(1.6*v)
            send = .13
        elif inst == 'reed':
            vibrato = .22*np.sin(32*t)*(1-np.exp(-4*t))
            v = np.sin(p+vibrato)+.23*np.sin(3*p+vibrato)+.12*np.sin(5*p+vibrato)
            v *= np.exp(-3.2*t)*(1-np.exp(-36*t))
            send = .25
        elif inst == 'organ':
            # Sparse slow beating, with a soft, filtered noise floor.
            env = (1-np.exp(-1.7*t))*release
            v = (.45*np.sin(p)+.32*np.sin(p*1.003)+.21*np.sin(p*.997)
                 +.12*np.sin(2.005*p+.17*np.sin(1.7*t)))
            v += .12*filter_band(self.rng.normal(size=t.size), f*.82, f*1.21)
            v *= .82+.16*np.sin(2.5*t)
            send=.4
        else:
            raise ValueError(inst)
        self.mix(beat, v*env, level, pan, send)

    def hit(self, kind, at, gain, pan=0):
        t = np.arange(round(.44*SR))/SR
        n = self.rng.normal(size=t.size)
        if kind == 'kick':
            v = np.sin(TAU*(49*t+1.9*(1-np.exp(-39*t))))*np.exp(-10*t)
            v += .16*filter_band(n, 700, 2700)*np.exp(-108*t)
        elif kind == 'rim':
            v = sum(np.sin(TAU*f*t)*np.exp(-r*t) for f,r in [(675,64),(510,89),(1270,116)])
            v += filter_band(n, 1100, 4900)*np.exp(-74*t)
        elif kind == 'brush':
            v = filter_band(n, 2100, 9600)*(1-np.exp(-27*t))*np.exp(-14*t)
        elif kind == 'snare':
            v = np.sin(TAU*203*t)*np.exp(-23*t)+1.2*filter_band(n, 1100, 7700)*np.exp(-21*t)
            v += .31*np.roll(v, 388)
        else:
            v = filter_band(n, 6400, 13000)*np.exp(-(65 if kind=='hat' else 18)*t)
        self.mix(at, v, gain*self.rng.uniform(.92,1.06), pan, .045 if kind=='kick' else .19)

    def finish(self, folder):
        # Circular impulses keep both the long room tail and the bass continuous at the seam.
        for k in range(2):
            src=self.room[:, k]
            delay = round(self.beat*SR*(.75 if k else .5))
            self.out[:, 1-k] += np.roll(src, delay)*.45
            t = np.arange(SR*2)/SR
            ir = filter_band(self.rng.normal(size=t.size), 200, 4400)
            ir *= (1-np.exp(-30*t))*np.exp(-4*t)
            ir *= .94 / np.sqrt(ir@ir)
            wet = signal.fftconvolve(src, ir)
            self.out[:, k] += wet[:self.frames]
            self.out[:len(wet)-self.frames, k] += wet[self.frames:]
        a=self.out
        a -= np.mean(a,axis=0)
        a=np.tanh(a*(10**(self.target/20)/np.sqrt(np.mean(a*a))))
        peak=np.max(np.abs(a))
        a*=min(1,.87/peak)
        out=folder/f'bgm_{self.name}.mp3'
        print(out.name,round(len(a)/SR,2),'s',round(10*np.log10(np.mean(a*a)),2),'dBFS',
              'peak',round(np.max(np.abs(a)),3),'seam',round(np.max(np.abs(a[-1]-a[0])),5),flush=True)
        subprocess.run(['ffmpeg','-nostdin','-hide_banner','-loglevel','error','-f','f32le','-ar',str(SR),
                        '-ac','2','-i','pipe:0','-map_metadata','-1','-codec:a','libmp3lame','-b:a','112k',
                        '-write_xing','1','-y',str(out)],input=a.astype('<f4').tobytes(),check=True)


# Eight bars at a time. The checkout chime (major sixth, fifth, third) is
# shortened by one semitone in the office and comes back intact at dawn.
MORNING = [
    (38,[54,57,61,64]), (35,[50,54,57,62]), (40,[55,59,62,66]), (33,[52,55,59,62]),
    (42,[57,61,64,69]), (35,[54,57,62,66]), (31,[54,57,59,62]), (33,[52,55,61,64])
]
COUNTERS = [
    (38,[53,57,62,64]), (34,[50,53,57,62]), (31,[50,55,58,62]), (33,[52,55,58,61]),
    (38,[53,57,62,65]), (41,[55,60,65]), (34,[53,57,62,65]), (33,[52,55,58,61])
]
MOTIF = [
    [(1.5,73,.5),(2.25,69,.5),(3.5,66,1.15)], [(2,64,.5),(2.75,66,.25),(3,62,.6)],
    [(1,67,.52),(1.75,71,.95),(3.25,69,.5)], [(0,64,1.3),(2.5,61,.46),(3,64,.75)],
    [(0,73,.36),(.5,71,.44),(1.25,69,1.4),(3.5,66,.55)], [(1,62,1.2),(3,61,.49),(3.5,62,.5)],
    [(.25,59,.62),(1,62,.65),(2,66,1.2)], [(.5,67,.38),(1,64,.58),(2,61,1.06)]
]


def doors(r):
    for i in range(r.bars):
        bar=4*i
        j=i%8
        bridge=8<=i<16 and r.name=='shift'
        dawn=r.name=='escape'
        root, chord=MORNING[j]
        if bridge:
            root,chord=MORNING[(j+4)%8]
        for b,d,v in [(0,1.35,.138),(1.73,.32,.082),(2.5,.61,.1),(3.45,.39,.073)]:
            if bridge and b in (1.73,3.45):continue
            for k, note in enumerate(chord):
                r.play('ep',bar+b+k*.014,note,d,v,-.32+.1*k)
        for b,d,step,v in [(0,.9,0,.47),(1.5,.45,7,.27),(2,.48,12,.24),(3.46,.32,7,.23)]:
            r.play('bass',bar+b,root+step,d,v)
        if not bridge:
            for b,note,d in MOTIF[j]:
                if i<8 and j in (2,3,6,7) and not dawn:continue
                r.play('bell' if i<8 else 'ep',bar+b,note,d,.146 if not dawn else .22,.33)
                if dawn and i>=8:
                    r.play('pluck',bar+b,note-12,d,.14,-.34)
        else:
            for b, ix in [(.5,1),(1.5,0),(2.75,3)]:
                r.play('pluck',bar+b,chord[ix],.47,.15,.38)
        for b in [0,2.5] if not dawn else [0,1,2,3]:
            r.hit('kick',bar+b,.28 if not dawn else .49)
        for b in [1,3]:
            r.hit('rim' if not dawn else 'snare',bar+b,.098 if not dawn else .22,.12)
        for k in range(8):
            r.hit('brush' if k in [3,7] else 'hat',bar+k*.5+.043*(k%2),.072 if k%2 else .032,-.47)
        if dawn or bridge:
            r.play('organ',bar,chord[0],3.9,.113,-.25)


def after_hours(r):
    quiet=r.name=='outage'
    for i in range(r.bars):
        bar=4*i
        root, chord=COUNTERS[(i//2)%8]
        if i%2==0:
            r.play('organ',bar,root-5,7.95,.38,.05)
            r.play('organ',bar+.24,root+7,6.71,.14,-.55)
        if i%4==1 or (not quiet and i%2):
            r.play('organ',bar+.4,chord[-1],3.64,.072,.64)
        if i%4==2:
            for b,note in [(0,73),(1.54,68),(2.75,65 if i%8==2 else 64)]:
                r.play('bell',bar+b,note,1.46,.068 if quiet else .092, .08+b*.19)
        if quiet:
            if i in (1,6,11,12,15):
                r.play('ep',bar+2.75,50 if i%2 else 49,1.4,.087,-.43)
            continue
        if i!=r.bars-1:
            r.play('bass',bar+.04,root,.68,.22)
            r.play('bass',bar+.82,root+12,.37,.093)
        for k in [1,4,7] if 3<i<17 else [4]:
            r.play('pluck',bar+.5*k,chord[k%3],.26,.067,-.43)
            r.hit('brush',bar+.5*k,.034,.2)


def clock_out(r):
    boss,armed=r.name=='boss',r.name=='armed'
    for i in range(r.bars):
        bar=4*i
        root, chord=COUNTERS[i%8]
        if armed:
            root+=2;chord=[x+2 for x in chord]
        change=(i%8==7)
        drop=8<=i<10 and not armed
        pulses=[(0,0),(.75,12),(1.5,7),(2,0),(2.5,7),(3.5,12)] if not boss else [
            (0,0),(.5,0),(1.5,12),(2,7),(2.75,0),(3.5,6)]
        for b,step in pulses:
            if drop and b>.5:continue
            r.play('bass',bar+b,root+step,.59 if step==0 else .27,.48 if step==0 else .32)
            r.play('pluck',bar+b,root+step+12,.27,.21,.18)
        for b,k in [(.5,0),(1,2),(1.75,1),(2.5,0),(3.5,2)]:
            r.play('pluck',bar+b,chord[k],.31,.068 if i<4 else .104,-.41)
        if i>=4:
            for b in ([1,3] if boss else [.01,2.5]):
                if change and b>2:continue
                for k,note in enumerate(chord[:3]):
                    r.play('reed' if boss else 'ep',bar+b,note,.5 if boss else .9,.16,.16*k-.2)
        if i%4 in [0,1] and not drop:
            notes=([74,73,69,65] if boss else [69,64,62,65])
            for k,b in enumerate([.25,.75,1.5,2.75]):
                r.play('reed' if boss else 'bell',bar+b,notes[k]+(2 if armed else 0),.4,.12,.35)
        if not drop:
            for b in ([0,.75,2.5] if armed else [0,1.5,2,3.25]):
                r.hit('kick',bar+b,.59)
            for b in [1,3]:
                r.hit('snare',bar+b,.24,-.02)
            if change:
                for k in range(3):
                    r.hit('snare',bar+3.25+k*.25,.08+k*.045,-.4+.23*k)
        for k in range(8):
            r.hit('hat' if k!=5 else 'open',bar+.5*k,.1 if k%2 else .042,-.36)
        if i%4==0:
            r.play('organ',bar+.02,chord[0],6.5,.185,.49)


if __name__ == '__main__':
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument('folder',type=Path)
    cli.add_argument('names',nargs='*')
    args=cli.parse_args()
    args.folder.mkdir(exist_ok=True,parents=True)
    for name in args.names or TRACKS:
        record=Record(name)
        if name in ('shift','escape'):
            doors(record)
        elif name in ('outage','closing'):
            after_hours(record)
        else:
            clock_out(record)
        record.finish(args.folder)
