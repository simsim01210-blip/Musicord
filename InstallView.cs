using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Text;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Windows.Forms;
using System.Threading.Tasks;

sealed class InstallView : Form {
    internal const int W=612,H=410;
    const double tau=2*Math.PI;
    readonly Stopwatch watch=Stopwatch.StartNew();
    readonly Timer ticker=new Timer{Interval=15};
    [DllImport("user32.dll")]static extern bool SystemParametersInfo(uint action,uint param,out int enabled,uint flag);
    static bool Animations(){int allowed;return !SystemParametersInfo(0x1042,0,out allowed,0)||allowed!=0;}
    readonly bool motion=Animations();
    readonly Font brand=new Font("Segoe UI",18,FontStyle.Bold,GraphicsUnit.Pixel);
    readonly StringFormat align=new StringFormat(StringFormat.GenericTypographic){LineAlignment=StringAlignment.Center,FormatFlags=StringFormatFlags.NoWrap};
    double previous=0,target=0,changed=-1,completed=-1;
    double speed=0,rate=3.6;
    bool closing;
    const int rings=88,steps=48;
    readonly PointF[][] paths=new PointF[rings][];
    readonly double[] z=new double[rings],cosB=new double[steps+1],sinB=new double[steps+1];
    readonly bool removing;
    bool asking;
    readonly bool updating;
    readonly Font completionFont=new Font("Malgun Gothic",16,FontStyle.Bold,GraphicsUnit.Pixel);
    readonly StringFormat centered=new StringFormat{Alignment=StringAlignment.Center,LineAlignment=StringAlignment.Center};
    readonly Bitmap record;
    readonly PointF[] strand=new PointF[91],bar=new PointF[4];
    readonly double[] crest=new double[91],spread=new double[91],curl=new double[91];
    static readonly int[] markTops={29,14,25,9,29};
    static readonly int[] markLeft={0,12,26,40,54};
    internal InstallView(bool remove=false,bool update=false){
        removing=remove;updating=update;
        if(!remove)record=PressRecord();
        for(int i=0;i<rings;i++)paths[i]=new PointF[steps+1];
        for(int k=0;k<=steps;k++){cosB[k]=Math.Cos(tau*k/steps);sinB[k]=Math.Sin(tau*k/steps);}
        Text=removing?"Musicord 삭제":"Musicord"; AccessibleName=Text;
        Brand.AboveDiscord(this);
        Icon=Brand.WindowIcon;
        FormBorderStyle=FormBorderStyle.None; StartPosition=FormStartPosition.CenterScreen;
        BackColor=Color.Black;ForeColor=Color.White;AutoScaleMode=AutoScaleMode.None;
        SetStyle(ControlStyles.OptimizedDoubleBuffer|ControlStyles.UserPaint|ControlStyles.AllPaintingInWmPaint|ControlStyles.ResizeRedraw,true);
        using(var g=CreateGraphics()){
            double ratio=Math.Min(g.DpiX/96.0, Math.Min(Screen.PrimaryScreen.WorkingArea.Width/(double)W,Screen.PrimaryScreen.WorkingArea.Height/(double)H));
            ClientSize=new Size((int)(W*ratio),(int)(H*ratio));
        }
        ticker.Tick+=(s,e)=>{
            if(!asking&&WindowState!=FormWindowState.Minimized)Invalidate();
            if(completed>=0&&Now-completed>1)ticker.Stop();
        };
        Shown+=(s,e)=>{watch.Restart();if(motion)ticker.Start();};
        FormClosing+=(s,e)=>{if(!closing&&!asking&&e.CloseReason==CloseReason.UserClosing)e.Cancel=true;};
        MouseMove+=(s,e)=>Cursor=MinHit(e.X,e.Y)?Cursors.Hand:Cursors.Default;
        MouseDown+=(s,e)=>{if(e.Button==MouseButtons.Left&&MinHit(e.X,e.Y))WindowState=FormWindowState.Minimized;};
    }
    bool MinHit(int x,int y){return ClientSize.Width>0&&ClientSize.Height>0&&x*W/ClientSize.Width>546&&y*H/ClientSize.Height<64;}
    protected override void WndProc(ref Message m){
        base.WndProc(ref m);
        if(m.Msg==0x84&&(int)m.Result==1){
            Point p=PointToClient(MousePosition);
            if(!MinHit(p.X,p.Y))m.Result=new IntPtr(2);
        }
    }
    protected override void Dispose(bool disposing){
        if(disposing){ticker.Dispose();brand.Dispose();align.Dispose();completionFont.Dispose();centered.Dispose();if(record!=null)record.Dispose();}
        base.Dispose(disposing);
    }
    internal void Finish(){closing=true;Close();}
    internal Task<bool> ConfirmRemoval(){
        asking=true;
        var reply=new TaskCompletionSource<bool>();
        float scale=ClientSize.Width/(float)W;
        var font=new Font("Malgun Gothic",13*scale,FontStyle.Bold,GraphicsUnit.Pixel);
        Button[] buttons=new Button[2];
        for(int i=0;i<2;i++){
            bool yes=i==1;
            var b=buttons[i]=new Button{Text=yes?"삭제":"취소",Font=font,FlatStyle=FlatStyle.Flat,
                ForeColor=yes?Color.Black:Color.White,BackColor=yes?Color.White:Gray(28),
                Cursor=Cursors.Hand,UseVisualStyleBackColor=false};
            b.FlatAppearance.BorderSize=0;
            b.SetBounds((int)((170+i*142)*scale),(int)(287*scale),(int)(130*scale),(int)(39*scale));
            b.Click+=(s,e)=>{
                if(!asking)return;
                asking=false;CancelButton=null;
                foreach(var item in buttons)item.Dispose();
                font.Dispose();watch.Restart();Invalidate();
                reply.TrySetResult(yes);
            };
            Controls.Add(b);
        }
        CancelButton=buttons[0];buttons[0].Focus();Invalidate();
        return reply.Task;
    }
    static double Clamp(double x){return Math.Max(0,Math.Min(1,x));}
    static double Ease(double x){x=Clamp(x);return x*x*x*(10+x*(-15+6*x));}
    static double Mix(double a,double b,double s){return a+(b-a)*s;}
    static Color Gray(int c){return Color.FromArgb(c,c,c);}
    static PointF P(double x,double y){return new PointF((float)x,(float)y);}
    double Now{get{return watch.Elapsed.TotalSeconds;}}
    internal void Phase(int value,string text){Set(value,text,Now);AccessibleDescription=text;Invalidate();}
    internal void Set(int value,string text,double now){
        double nextSpeed;
        previous=Sample(now,out nextSpeed);
        target=value==100?100:value>=90?98.8:value>=72?89:value>=46?71:value>=24?45:value>=16?23:15;
        rate=value==100?9.2:value>=90?.62:value>=72?1.8:3.65;
        speed=Math.Min(nextSpeed,rate*(target-previous));
        changed=now;
        if(value==100)completed=now;
    }
    internal async Task Minimum(double seconds){if(!motion)return;int ms=(int)((seconds-Now)*1000);if(ms>0)await Task.Delay(ms);}
    double Sample(double now,out double velocity){
        // A critically damped curve preserves motion across phase boundaries.
        double elapsed=Math.Max(0,now-changed),gap=target-previous;
        double decay=Math.Exp(-rate*elapsed),slope=rate*gap-speed;
        velocity=(speed+rate*slope*elapsed)*decay;
        return target-(gap+slope*elapsed)*decay;
    }
    internal double Percent(double now){
        double velocity;
        return completed>=0&&now-completed>=1?100:Sample(now,out velocity);
    }
    protected override void OnPaint(PaintEventArgs e){
        e.Graphics.ScaleTransform(ClientSize.Width/(float)W,ClientSize.Height/(float)H);
        Render(e.Graphics,Now,motion);
    }
    static void Mark(Graphics g,int x,int y,int strength){
        using(var pen=new Pen(Gray(strength),1)){g.DrawLine(pen,x-4,y,x+4,y);g.DrawLine(pen,x,y-4,x,y+4);}
    }
    internal void Render(Graphics g,double clock,bool animate){
        g.Clear(Color.Black);g.SmoothingMode=SmoothingMode.AntiAlias;
        g.TextRenderingHint=TextRenderingHint.AntiAliasGridFit;
        double t=animate?clock:2.25;
        double end=completed<0?-1:animate?clock-completed:2;
        double value=animate?Percent(clock):target;
        using(var border=new Pen(Gray(44)))g.DrawRectangle(border,0,0,W-1,H-1);
        using(var p=new Pen(Color.White,1.5f)){g.DrawLine(p,561,37,577,37);}
        Brand.Draw(g,24,15,44);
        g.DrawString(removing?"Musicord  /  Remove":updating?"Musicord  /  Update":"Musicord",brand,Brushes.White,71,36,align);
        if(!removing){
            DrawPlayback(g,t,end,value);
            return;
        }
        foreach(int x in new[]{38,W-38})foreach(int y in new[]{84,316})Mark(g,x,y,81);
        if(asking){
            using(var title=new Font("Malgun Gothic",23,FontStyle.Bold,GraphicsUnit.Pixel))
            using(var body=new Font("Malgun Gothic",14,GraphicsUnit.Pixel))
            using(var center=new StringFormat{Alignment=StringAlignment.Center,LineAlignment=StringAlignment.Center}){
                g.DrawString("Musicord를 삭제할까요?",title,Brushes.White,306,144,center);
                g.DrawString("저장된 로그인 정보와 설정, 이전 버전도 함께 삭제합니다.\n다른 플러그인은 유지되며 실행 중인 Discord는 다시 시작됩니다.",body,Brushes.LightGray,306,210,center);
            }
            return;
        }
        if(removing){g.TranslateTransform(W,0);g.ScaleTransform(-1,1);}
        DrawSignal(g,t,end);
        if(removing){
            g.TranslateTransform(W,0);g.ScaleTransform(-1,1);
            if(end>.6)using(var label=new Font("Malgun Gothic",15,FontStyle.Bold,GraphicsUnit.Pixel))
            using(var ink=new SolidBrush(Gray((int)(255*Ease((end-.6)/.32)))))
            using(var center=new StringFormat{Alignment=StringAlignment.Center})
                g.DrawString("삭제 완료",label,ink,306,278,center);
        }
        // Thin waveform. Fractional positions keep the leading edge moving between ticks.
        const int count=136;
        double head=36+540*value/100;
        using(var p=new Pen(Color.White,1.25f){StartCap=LineCap.Round,EndCap=LineCap.Round}){
            for(int i=0;i<count;i++){
                float x=36+4*i;
                double distance=(x-head)/4;
                double swell=Math.Exp(-distance*distance/17)*(1-Ease(end/.64));
                float height=(float)((i%9==0?4.2:2.6)+5.7*swell);
                p.Color=Gray((int)Mix(56,255,Ease((1.8-distance)/3.6+Ease(end/.75))));
                g.DrawLine(p,x,363-height,x,363+height);
            }
        }
    }
    // The groove texture is built once. Only its rotation changes per frame.
    static Bitmap PressRecord(){
        const int size=384;
        var bitmap=new Bitmap(size,size,System.Drawing.Imaging.PixelFormat.Format32bppPArgb);
        var pixels=new int[size*size];
        for(int y=0;y<size;y++)for(int x=0;x<size;x++){
            double a=(x+.5-size*.5)*2/size,b=(y+.5-size*.5)*2/size;
            double r=Math.Sqrt(a*a+b*b);
            if(r>=1)continue;
            double theta=Math.Atan2(b,a);
            double light=.5+.5*Math.Cos(2*theta+.2*r);
            double glint=Math.Pow(light,13)+.13*Math.Pow(.5+.5*Math.Cos(4*theta+1),7);
            double grooves=.5+.5*Math.Cos(r*169);
            double level=9+5*grooves+glint*(49+31*grooves)+12*light;
            if(r>.966)level=9+36*light;
            if(r<.564)level=6+4*r;
            if(r>.986||Math.Abs(r-.564)<.006)level=57+149*glint;
            int alpha=(int)(255*Clamp((1-r)*size*.5));
            int v=(int)(level*alpha/255);
            pixels[y*size+x]=(alpha<<24)|(v<<16)|(v<<8)|v;
        }
        var data=bitmap.LockBits(new Rectangle(0,0,size,size),System.Drawing.Imaging.ImageLockMode.WriteOnly,bitmap.PixelFormat);
        Marshal.Copy(pixels,0,data.Scan0,pixels.Length);
        bitmap.UnlockBits(data);
        return bitmap;
    }
    static double Bell(double x){return Math.Exp(-x*x);}
    void DrawWaves(Graphics g,double t,double intro,double fade){
        if(fade<.003||intro<.002)return;
        // Each strand follows the same crest, with a phase offset through the ribbon.
        using(var pen=new Pen(Color.White,.84f)){
            for(int side=-1;side<=1;side+=2){
                double phase=t*1.88+side*(updating?1.35:.7);
                for(int i=0;i<strand.Length;i++){
                    double u=i/90.0;
                    double w=Math.Sin(Math.PI*u);
                    double scale=fade*intro*w;
                    crest[i]=scale*(38*Math.Sin(6.2*u+phase)+12*Math.Sin(12*u-1.7*phase));
                    spread[i]=scale*(35*Math.Cos(5.2*u-phase*.6)+9*Math.Sin(15*u+phase));
                    curl[i]=scale*(18*Math.Sin(9*u-phase*.86)+6*Math.Sin(18*u+phase));
                }
                for(int line=0;line<25;line++){
                    double f=line/12.0-1;
                    for(int i=0;i<strand.Length;i++){
                        double x=50+218*(i/90.0)*intro;
                        strand[i]=P(x,crest[i]+spread[i]*f+curl[i]*(f*f-.55));
                    }
                    double highlight=Bell(3*(f-.65*Math.Sin(phase*1.3)));
                    pen.Color=Color.FromArgb((int)(fade*intro*(34+60*f*f+94*highlight)),Color.White);
                    g.DrawLines(pen,strand);
                }
                g.ScaleTransform(-1,-1);
            }
        }
    }
    void DrawOrbit(Graphics g,double t,double birth,double fade){
        double radius=95+2*Math.Sin(2.1*t);
        double angle=t*(updating?2.02:1.55)-1.75;
        double light=birth*fade;
        if(light<.002)return;
        using(var pen=new Pen(Gray((int)(38*light)),.9f)){
            float r=(float)radius;
            g.DrawEllipse(pen,-r,-r,2*r,2*r);
            for(int arm=0;arm<(updating?2:1);arm++){
                double start=angle+arm*Math.PI;
                for(int i=0;i<32;i++){
                    double f=i/32.0;
                    double len=updating?2.18:3.24;
                    pen.Width=(float)(.8+f*.82);
                    pen.Color=Gray((int)(light*(39+214*f*f)));
                    g.DrawArc(pen,-r,-r,2*r,2*r,(float)((start-(1-f)*len)*360/tau),(float)(len*360/tau/32+.36));
                }
                var pos=P(radius*Math.Cos(start),radius*Math.Sin(start));
                using(var glow=new SolidBrush(Color.FromArgb((int)(light*27),Color.White))){
                    for(int k=3;k<=10;k+=3)g.FillEllipse(glow,pos.X-k,pos.Y-k,2*k,2*k);
                    glow.Color=Gray((int)(255*light));
                    g.FillEllipse(glow,pos.X-2.35f,pos.Y-2.35f,4.7f,4.7f);
                }
            }
        }
    }
    void DrawEmblem(Graphics g,double t,double exit){
        using(var ink=new SolidBrush(Gray((int)(255*(1-exit))))){
            for(int i=0;i<5;i++){
                double birth=Ease((t-.18-i*.048)/.46);
                double beat=1+.11*Math.Sin(t*4.5-i*1.33)+.048*Math.Sin(t*7.2+i);
                double h=(50-markTops[i])*birth*beat*(1-exit);
                double x=markLeft[i]-33,y=20;
                if(h<.02)continue;
                bar[0]=P(x,y);bar[1]=P(x+9.8,y);
                bar[2]=P(x+9.8+h*.147,y-h+(i==2||i==4?3:-3)*birth*(1-exit));
                bar[3]=P(x+h*.147,y-h);
                g.FillPolygon(ink,bar);
            }
        }
    }
    void DrawPlayback(Graphics g,double t,double end,double value){
        var save=g.Save();
        double intro=Ease(t/.59),birth=Ease((t-.04)/.66);
        double done=Ease(end/.57),fade=1-Ease(end/.45);
        g.TranslateTransform(W/2,(float)(201-8*done));
        DrawWaves(g,t,intro,fade);
        double radius=(82*birth+3.8*Bell((t-.64)/.13))*(1-done);
        if(radius>.1){
            var state=g.Save();
            g.RotateTransform((float)(-48+29*t-64*(1-birth)+42*done));
            g.InterpolationMode=InterpolationMode.Bilinear;
            g.PixelOffsetMode=PixelOffsetMode.HighQuality;
            float r=(float)radius;
            g.DrawImage(record,-r,-r,r*2,r*2);
            g.Restore(state);
            DrawOrbit(g,t,birth,fade);
            DrawEmblem(g,t,Ease(end/.25));
        }
        if(end>0){
            double fill=Ease((end-.1)/.39);
            float r=(float)(43*fill+2.4*Bell((end-.47)/.085));
            if(r>.02)g.FillEllipse(Brushes.White,-r,-r,2*r,2*r);
            double check=Ease((end-.32)/.36);
            if(check>0){
                using(var pen=new Pen(Color.Black,4.6f){StartCap=LineCap.Round,EndCap=LineCap.Round,LineJoin=LineJoin.Round}){
                    var a=P(-16,0);var b=P(-4.5,11.5);
                    if(check<.34)g.DrawLine(pen,a,P(Mix(-16,-4.5,check/.34),11.5*check/.34));
                    else g.DrawLines(pen,new[]{a,b,P(Mix(-4.5,17,(check-.34)/.66),Mix(11.5,-11,(check-.34)/.66))});
                }
            }
            double show=Ease((end-.39)/.32);
            if(show>0)using(var ink=new SolidBrush(Gray((int)(255*show))))
                g.DrawString(updating?"업데이트 완료":"설치 완료",completionFont,ink,0,(float)(84-11*show),centered);
        }
        g.Restore(save);
        DrawProgress(g,t,value,end);
    }
    void DrawProgress(Graphics g,double t,double value,double end){
        double fade=1-Ease(end/.66);
        double start=Ease(t/.38);
        double head=36+540*Mix(value/100,1,Ease(end/.57));
        using(var pen=new Pen(Gray(47),1.3f){StartCap=LineCap.Round,EndCap=LineCap.Round}){
            g.DrawLine(pen,36,364,576,364);
            pen.Color=Color.White;
            if(head>36)g.DrawLine(pen,36,364,(float)head,364);
            if(fade<=.001)return;
            for(int i=-9;i<=9;i++){
                double x=head+i*3.0;
                if(x<36||x>576)continue;
                double h=start*fade*Bell(i/4.0)*(4.8+2.4*Math.Cos(t*9-.87*i));
                if(h<.45)continue;
                pen.Color=Gray((int)Mix(i>0?47:255,255,fade*Bell(i/4.5)));
                g.DrawLine(pen,(float)x,(float)(364-h),(float)x,(float)(364+h));
            }
        }
    }
    void DrawSignal(Graphics g,double t,double end){
        var state=g.Save();
        g.TranslateTransform(W/2,200);
        double fold=Ease((t-.25)/1.12),done=Ease(end/.72);
        double turn=.49*Math.Sin(t*.95)+.42;
        double ct=Math.Cos(turn),st=Math.Sin(turn);
        double tip=1.04+.44*Math.Sin(t*1.36);
        double co=Math.Cos(tip),si=Math.Sin(tip);
        for(int j=0;j<rings;j++){
            var path=paths[j];
            double r=j/(double)rings,a=r*tau-Math.PI/2;
            double x0=(r-.5)*408;
            double pulse=Math.Sin(a*3-4.4*t);
            double amp=3+47*Math.Pow(.5+.5*pulse,2)*(.54+.46*Math.Cos(2*a+t)) + 22*Math.Pow(.5+.5*Math.Sin(7*a+4*t),4);
            double rise=Ease((t+.12-.24*r)/.32);
            double f=Ease((t-.20-.24*r)/.99);
            double stroke=Ease((end-.17*r)/.54);
            double angle=a+.23*Math.Sin(1.22*t)+.08*Math.Cos(a*3+t);
            double ca=Math.Cos(angle),sa=Math.Sin(angle);
            double orbit=85+14*Math.Sin(3*angle-1.8*t);
            double height=27*Math.Cos(angle*2+1.7*t);
            double radius=32+10*Math.Sin(3*angle+2.5*t)+4*Math.Cos(7*angle-t);
            double tw=angle*1.5+t*1.4;
            z[j]=(orbit*sa*si+height*co)*fold;
            double ctW=Math.Cos(tw),stW=Math.Sin(tw);
            for(int k=0;k<=steps;k++){
                double b=tau*k/steps;
                double u=radius*cosB[k],v=radius*sinB[k]*.68;
                double radial=orbit+u*ctW-v*stW;
                double h=height+u*stW+v*ctW;
                double ax=radial*ca,ay=radial*sa*co-h*si,az=radial*sa*si+h*co;
                double proj=510/(530-az);
                double x=(ax*ct-ay*st)*proj*1.25,y=(ax*st+ay*ct)*proj*.88;
                double rx=Mix(x0+1.02*sinB[k],x,f),ry=Mix(amp*cosB[k]*rise,y,f);
                if(stroke<=0){path[k]=P(rx,ry);continue;}
                double cycle=a+b/rings+end*.35;
                path[k]=P(Mix(rx,55*Math.Cos(cycle),stroke),Mix(ry,55*Math.Sin(cycle),stroke));
            }
        }
        Array.Sort(z,paths);
        using(var pen=new Pen(Color.White,1.12f){LineJoin=LineJoin.Round}){
            for(int i=0;i<rings;i++){
                int light=(int)Mix(244,92+160*Clamp((z[i]+90)/190),fold);
                pen.Color=Gray((int)Mix(light,255,done));
                pen.Width=(float)Mix(1.14,2.3,done);
                if(done>.999){g.DrawEllipse(pen,-55,-55,110,110);break;}
                if(done<.94)g.FillPolygon(Brushes.Black,paths[i]);
                g.DrawLines(pen,paths[i]);
            }
        }
        if(end>.43){
            double f=Ease((end-.43)/.46);
            using(var pen=new Pen(Color.White,5.5f){StartCap=LineCap.Round,EndCap=LineCap.Round,LineJoin=LineJoin.Round}){
                int d=removing?-1:1;
                var a=P(-20*d,0);var b=P(-6*d,14);var c=P(23*d,-16);
                if(f<.34)g.DrawLine(pen,a,P(Mix(a.X,b.X,f/.34),Mix(a.Y,b.Y,f/.34)));
                else g.DrawLines(pen,new[]{a,b,P(Mix(b.X,c.X,(f-.34)/.66),Mix(b.Y,c.Y,(f-.34)/.66))});
            }
        }
        g.Restore(state);
    }
}



