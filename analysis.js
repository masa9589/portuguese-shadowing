/* Acoustic similarity, not validated phoneme/pronunciation grading. */
(function(root){
const clamp=(v,a=0,b=100)=>Math.max(a,Math.min(b,v));
const tokens=s=>(s.toLowerCase().normalize('NFC').match(/[\p{L}\p{N}]+/gu)||[]);
function align(expected, heard){
 const a=tokens(expected),b=tokens(heard),n=a.length,m=b.length;
 const d=Array.from({length:n+1},()=>Array(m+1).fill(0));
 for(let i=0;i<=n;i++)d[i][0]=i;for(let j=0;j<=m;j++)d[0][j]=j;
 for(let i=1;i<=n;i++)for(let j=1;j<=m;j++)d[i][j]=Math.min(d[i-1][j]+1,d[i][j-1]+1,d[i-1][j-1]+(a[i-1]!==b[j-1]));
 let i=n,j=m,out=[];
 while(i||j){if(i&&j&&d[i][j]===d[i-1][j-1]+(a[i-1]!==b[j-1])){out.push({expected:a[--i],heard:b[--j],ok:a[i]===b[j]});}else if(i&&d[i][j]===d[i-1][j]+1){out.push({expected:a[--i],heard:'',ok:false});}else{out.push({expected:'',heard:b[--j],ok:false});}}
 return {score:n?Math.round(clamp(100*(1-d[n][m]/n))):null,items:out.reverse(),words:n,matched:out.filter(x=>x.ok).length,errors:d[n][m]};
}
const mean=x=>x.reduce((a,b)=>a+b,0)/x.length;
function quant(x,p){const a=[...x].sort((a,b)=>a-b);return a[Math.floor((a.length-1)*p)]||0;}
function analyze(samples,sr){
 // Downsample to ~8kHz with averaging; 40ms frames, 20ms hop. Limit long clips.
 const step=Math.max(1,Math.round(sr/8000)),r=sr/step,len=Math.min(samples.length,Math.floor(sr*90));const x=new Float32Array(Math.floor(len/step));
 for(let i=0;i<x.length;i++){let v=0;for(let j=0;j<step;j++)v+=samples[i*step+j];x[i]=v/step;}
 const win=Math.round(.04*r),hop=Math.round(.02*r),frames=[];
 for(let i=0;i+win<=x.length;i+=hop){let avg=0,e=0;for(let j=0;j<win;j++)avg+=x[i+j];avg/=win;for(let j=0;j<win;j++)e+=(x[i+j]-avg)**2;frames.push({i,db:10*Math.log10(e/win+1e-10),pitch:null});}
 if(!frames.length)return null;const peak=quant(frames.map(f=>f.db),.95); if(peak< -57)return null;
 const threshold=Math.max(-60,peak-28);let first=frames.findIndex(f=>f.db>=threshold),last=frames.findLastIndex(f=>f.db>=threshold);if(first<0||last-first<5)return null;
 const f=frames.slice(first,last+1),minlag=Math.floor(r/420),maxlag=Math.min(Math.ceil(r/70),Math.floor(win/2));
 for(const v of f){if(v.db<threshold+3)continue;const cor=[];let best=0;for(let lag=minlag;lag<=maxlag;lag++){let ab=0,aa=0,bb=0;for(let j=0;j<win-lag;j++){let a=x[v.i+j],b=x[v.i+j+lag];ab+=a*b;aa+=a*a;bb+=b*b;}const c=ab/Math.sqrt(aa*bb+1e-12);cor[lag]=c;if(c>best)best=c;}
 if(best<.62)continue;let k=minlag;for(;k<=maxlag;k++)if(cor[k]>=Math.max(.62,best*.9)&&(cor[k-1]??-1)<=cor[k]&&(cor[k+1]??-1)<=cor[k])break;if(k<=maxlag)v.pitch=r/k;}
 const pitches=f.filter(v=>v.pitch).map(v=>12*Math.log2(v.pitch)),med=quant(pitches,.5);const n=48;let pitch=[],energy=[];
 for(let k=0;k<n;k++){const start=Math.floor(k*f.length/n),end=Math.max(start+1,Math.floor((k+1)*f.length/n)),seg=f.slice(start,end),p=seg.filter(v=>v.pitch).map(v=>12*Math.log2(v.pitch)-med);pitch.push(p.length?mean(p):null);energy.push(mean(seg.map(v=>clamp((v.db-threshold)/(peak-threshold||1),0,1))));}
 let silence=0,run=0;for(const v of f){if(v.db<threshold){run++;}else{if(run*hop/r>=.15)silence+=run*hop/r;run=0;}}if(run*hop/r>=.15)silence+=run*hop/r;
 return {duration:Math.min(len/sr,(f.length-1)*hop/r+win/r),silence,pitch,energy,voiced:pitches.length,range:pitches.length?quant(pitches,.9)-quant(pitches,.1):null,levelRange:peak-quant(f.map(v=>v.db),.2)};
}
function compare(ref,own){if(!ref||!own)return null;const pairs=ref.pitch.map((v,i)=>[v,own.pitch[i]]).filter(([a,b])=>a!==null&&b!==null);const intonation=pairs.length>=8&&ref.voiced>=10&&own.voiced>=10?Math.round(clamp(100-mean(pairs.map(([a,b])=>Math.abs(a-b)))*12)):null;
 const speed=Math.round(100*Math.min(ref.duration,own.duration)/Math.max(ref.duration,own.duration));const energyDiff=mean(ref.energy.map((v,i)=>Math.abs(v-own.energy[i])));const pauseDiff=Math.abs(ref.silence/ref.duration-own.silence/own.duration);
 const rhythm=Math.round(clamp(100-80*energyDiff-100*pauseDiff));const dynamics=Math.round(clamp(100-Math.abs(ref.levelRange-own.levelRange)*3));return {intonation,rhythm,dynamics,speed};}
function total(parts){const weights={word:20,intonation:30,rhythm:25,dynamics:15,speed:10};let s=0,w=0;for(const [k,v] of Object.entries(parts)){if(Number.isFinite(v)&&weights[k]){s+=v*weights[k];w+=weights[k];}}return w?{score:Math.round(s/w),coverage:w}:null;}
const api={tokens,align,analyze,compare,total};if(typeof module!=='undefined')module.exports=api;else root.ShadowAnalysis=api;
})(typeof globalThis!=='undefined'?globalThis:this);
