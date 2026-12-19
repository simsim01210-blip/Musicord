using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Diagnostics;
using System.Windows.Forms;
using System.Threading.Tasks;
using System.Runtime.InteropServices;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

class LoginFrame : Form {
    [DllImport("user32.dll")]static extern bool IsWindowEnabled(IntPtr window);
    [DllImport("user32.dll")]static extern bool IsWindowVisible(IntPtr window);
    [DllImport("user32.dll")]static extern bool EnableWindow(IntPtr window,bool enabled);
    [DllImport("user32.dll")]static extern IntPtr GetLastActivePopup(IntPtr window);
    [DllImport("user32.dll")]static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")]static extern IntPtr GetWindow(IntPtr window,uint command);
    [DllImport("user32.dll")]static extern IntPtr GetAncestor(IntPtr window,uint flags);
    [DllImport("user32.dll")]static extern uint GetWindowThreadProcessId(IntPtr window,out int pid);
    delegate bool WindowVisitor(IntPtr window,IntPtr state);
    [DllImport("user32.dll")]static extern bool EnumWindows(WindowVisitor visit,IntPtr state);
    [DllImport("user32.dll")] static extern bool SystemParametersInfo(uint a,uint b,out int c,uint d);
    [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr h,int attr,ref int value,int size);
    static bool Motion(){int x;return !SystemParametersInfo(0x1042,0,out x,0)||x!=0;}
    readonly bool motion=Motion();
    protected readonly WebView2 auth=new WebView2 {DefaultBackgroundColor=Color.FromArgb(18,18,19),TabIndex=0};
    protected readonly KeyButton done=new KeyButton("로그인 확인",0);
    readonly KeyButton back=new KeyButton("뒤로",1),refresh=new KeyButton("새로고침",2),
        mini=new KeyButton("최소화",3),expand=new KeyButton("최대화",4),exit=new KeyButton("닫기",5);
    readonly Label domain=new Label{TextAlign=ContentAlignment.MiddleCenter,ForeColor=Color.White,BackColor=Color.FromArgb(23,23,24),AutoEllipsis=true};
    readonly ToolTip hints=new ToolTip{InitialDelay=450,ShowAlways=true};
    readonly Timer ticker=new Timer{Interval=33};
    readonly Stopwatch time=Stopwatch.StartNew();
    readonly string service;
    readonly bool child;
    LoginFrame popup;
    bool opening;
    double checkInputAt,orphanSince;
    bool HasBlockingWindow(IntPtr owner){
        if(opening||popup!=null||OwnedForms.Length!=0||GetForegroundWindow()==IntPtr.Zero)return true;
        var last=GetLastActivePopup(owner);
        if(last!=owner&&IsWindowVisible(last))return true;
        // Some Windows sign-in surfaces live in another process. Wait for
        // those windows as well as dialogs directly owned by the WebView.
        bool blocked=false;
        var brokers=Process.GetProcessesByName("CredentialUIBroker");
        try{
            bool enumerated=EnumWindows((w,state)=>{
                if(w==owner||!IsWindowVisible(w))return true;
                if(GetWindow(w,4)==owner||GetAncestor(w,3)==owner)blocked=true;
                if(brokers.Length>0){
                    int pid;GetWindowThreadProcessId(w,out pid);
                    foreach(var broker in brokers)if(pid==broker.Id)blocked=true;
                }
                return !blocked;
            },IntPtr.Zero);
            return blocked||!enumerated;
        }finally{foreach(var broker in brokers)broker.Dispose();}
    }
    void CheckLoginInput(){
        if(service!="Spotify"||Now<checkInputAt)return;
        checkInputAt=Now+.25;
        // Only recover a native disable left on this form. A managed disable
        // or an active modal dialog must continue to block input.
        if(!Visible||!IsHandleCreated||!Enabled||Disposing||IsWindowEnabled(Handle)||HasBlockingWindow(Handle)){
            orphanSince=0;return;
        }
        if(orphanSince==0){orphanSince=Now;return;}
        if(Now-orphanSince<1.0)return;
        orphanSince=0;
        EnableWindow(Handle,true);
    }
    protected bool FocusPopup(){
        if(popup==null||popup.IsDisposed||!popup.Visible)return false;
        if(popup.WindowState==FormWindowState.Minimized)popup.WindowState=FormWindowState.Normal;
        popup.BringToFront();popup.Activate();popup.auth.Focus();return true;
    }
    void ClosePopup(){
        var p=popup;popup=null;
        if(p!=null&&!p.IsDisposed)p.Close();
    }
    static async Task UnloadPage(CoreWebView2 target){
        if(target==null)return;
        try{
            if(target.Source=="about:blank")return;
            var unloaded=new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
            EventHandler<CoreWebView2NavigationCompletedEventArgs> complete=(s,a)=>{
                try{if(target.Source=="about:blank")unloaded.TrySetResult(true);}
                catch(InvalidOperationException){unloaded.TrySetResult(false);}
            };
            target.NavigationCompleted+=complete;
            try{
                target.Navigate("about:blank");
                await Task.WhenAny(unloaded.Task,Task.Delay(800));
            }finally{target.NavigationCompleted-=complete;}
        }catch(InvalidOperationException){}
        catch(COMException){}
    }
    protected async Task ReleaseLogin(){
        ClosePopup();
        for(int i=0;i<22&&OwnedForms.Length>0;i++)await Task.Delay(45);
        if(!auth.IsDisposed)await UnloadPage(auth.CoreWebView2);
    }
    static bool TrustedOpener(string source){
        Uri uri;
        if(!Uri.TryCreate(source,UriKind.Absolute,out uri)||uri.Scheme!="https"||!uri.IsDefaultPort)return false;
        switch(uri.Host){
            case "soundcloud.com":case "www.soundcloud.com":case "secure.soundcloud.com":
            case "open.spotify.com":case "accounts.spotify.com":case "music.youtube.com":case "www.youtube.com":
            case "accounts.google.com":return true;
            default:return false;
        }
    }
    static bool AllowedNavigation(string url){
        Uri uri;
        return url=="about:blank"||Uri.TryCreate(url,UriKind.Absolute,out uri)&&uri.Scheme=="https"&&uri.UserInfo.Length==0;
    }
    async void OnNewWindow(object sender,CoreWebView2NewWindowRequestedEventArgs e){
        e.Handled=true;
        if(child||!Visible||IsDisposed||opening||linked)return;
        var parent=auth.CoreWebView2;
        if(parent==null||!TrustedOpener(parent.Source))return;
        string frame=null;
        try{var origin=e.OriginalSourceFrameInfo;if(origin!=null)frame=origin.Source;}catch(NotImplementedException){}
        if(!String.IsNullOrEmpty(frame)&&!TrustedOpener(frame))return;
        string requested=e.Uri;
        bool blank=String.IsNullOrEmpty(requested)||requested=="about:blank";
        // SoundCloud creates a blank browsing context first, then sets its location.
        if(!blank&&!AllowedNavigation(requested))return;
        if(!e.IsUserInitiated&&!blank&&!TrustedOpener(requested))return;
        if(FocusPopup())return;
        var defer=e.GetDeferral();
        opening=true;
        LoginFrame next=null;
        try{
            next=new LoginFrame(service,true);
            popup=next;
            next.Owner=this;
            var bounds=Screen.FromControl(this).WorkingArea;
            next.StartPosition=FormStartPosition.Manual;
            next.Location=new Point(Math.Max(bounds.Left,Math.Min(bounds.Right-next.Width,Left+(Width-next.Width)/2)),
                                    Math.Max(bounds.Top,Math.Min(bounds.Bottom-next.Height,Top+(Height-next.Height)/2)));
            if(Opacity==0)next.Opacity=0;
            next.FormClosed+=(s,args)=>{if(popup==next)popup=null;};
            var handle=next.Handle;
            await next.auth.EnsureCoreWebView2Async(parent.Environment);
            if(IsDisposed||!Visible||linked||next.IsDisposed||popup!=next){if(!next.IsDisposed)next.Dispose();return;}
            var target=next.auth.CoreWebView2;
            target.Settings.IsWebMessageEnabled=false;
            target.Settings.AreHostObjectsAllowed=false;
            target.Settings.IsPasswordAutosaveEnabled=false;
            target.Settings.IsGeneralAutofillEnabled=false;
            try{target.Profile.PreferredColorScheme=CoreWebView2PreferredColorScheme.Dark;}catch(NotImplementedException){}
            next.BindLocation(target);
            target.NavigationStarting+=(s,a)=>{if(!AllowedNavigation(a.Uri)){a.Cancel=true;next.Notice("이 주소를 열 수 없어요.");}};
            // Unload the cross-origin document before disposing the popup controller.
            // Otherwise the shared WebView2 process may exit on cancellation.
            bool closing=false,released=false;
            next.FormClosing+=async(s,a)=>{
                if(released||a.CloseReason!=CloseReason.UserClosing||IsDisposed||Disposing)return;
                a.Cancel=true;
                if(closing)return;
                closing=true;
                next.Hide();
                await UnloadPage(target);
                released=true;
                if(!next.IsDisposed&&next.IsHandleCreated)next.BeginInvoke((Action)(()=>{if(!next.IsDisposed)next.Close();}));
            };
            target.WindowCloseRequested+=(s,a)=>{
                if(closing)return;
                if(!next.IsDisposed&&next.IsHandleCreated)next.BeginInvoke((Action)(()=>{if(!next.IsDisposed)next.Close();}));
            };
            e.NewWindow=target;
            next.Show();FocusPopup();
        }catch(Exception){
            if(next!=null&&!next.IsDisposed)next.Dispose();
            if(popup==next)popup=null;
            if(!IsDisposed)Notice("로그인 창을 다시 열어 주세요.");
        }finally{
            opening=false;
            defer.Complete();
        }
    }
    readonly Font brand,body,caption,heading,subhead;
    readonly PointF[] line=new PointF[109];
    float scale;
    int rail,top,pad;
    bool loading,changing,linked,blankChild,pageFailed;
    const string CompleteText="계정 인증이 완료되었습니다.";
    double linkedAt;
    readonly Label success=new Label();
    readonly CountLabel closingHint=new CountLabel();
    static float Smooth(double t){
        t=Math.Max(0,Math.Min(1,t));return (float)(t*t*(3-2*t));
    }
    sealed class CountLabel:Label {
        const string tail="초 뒤에 창이 닫힙니다.";
        int seconds;
        float blend;
        public CountLabel(){DoubleBuffered=true;}
        public void Step(double elapsed,bool animate){
            int n=Math.Max(1,3-(int)elapsed);
            float next=!animate||n==3?1f:Smooth((elapsed-(3-n))/.19);
            if(seconds==n && blend==next)return;
            blend=next;
            if(seconds!=n){seconds=n;Text=n+tail;}
            Invalidate();
        }
        protected override void OnPaint(PaintEventArgs e){
            var g=e.Graphics;
            const TextFormatFlags flags=TextFormatFlags.SingleLine|TextFormatFlags.NoPadding;
            int digit=TextRenderer.MeasureText(g,"0",Font,Size.Empty,flags).Width+2;
            int rest=TextRenderer.MeasureText(g,tail,Font,Size.Empty,flags).Width;
            int x=(Width-digit-rest)/2;
            int shift=(int)Math.Round(Font.Height*.52);
            LabelAt(g,tail,Font,185,new Rectangle(x+digit,0,rest+2,Height),TextFormatFlags.Left);
            if(blend<1)LabelAt(g,(seconds+1).ToString(),Font,(int)(185*(1-blend)),
                new Rectangle(x,-(int)Math.Round(blend*shift),digit,Height),TextFormatFlags.HorizontalCenter);
            LabelAt(g,seconds.ToString(),Font,(int)(185*blend),
                new Rectangle(x,(int)Math.Round((1-blend)*shift),digit,Height),TextFormatFlags.HorizontalCenter);
        }
    }
    string note="";
    bool Wide{get{return rail>0;}}
    double Now{get{return time.Elapsed.TotalSeconds;}}
    double navStart,noticeEnd;
    int U(float n){return (int)Math.Round(n*scale);}
    Font Face(string family,int px,bool strong){return new Font(family,U(px),strong?FontStyle.Bold:FontStyle.Regular,GraphicsUnit.Pixel);}
    static GraphicsPath Round(Rectangle box,int radius){
        var p=new GraphicsPath(); int d=Math.Min(Math.Min(box.Width,box.Height),radius*2);
        p.AddArc(box.Left,box.Top,d,d,180,90);p.AddArc(box.Right-d,box.Top,d,d,270,90);
        p.AddArc(box.Right-d,box.Bottom-d,d,d,0,90);p.AddArc(box.Left,box.Bottom-d,d,d,90,90);
        p.CloseFigure();return p;
    }
    static void LabelAt(Graphics g,string value,Font font,int tone,Rectangle box,TextFormatFlags align){
        TextRenderer.DrawText(g,value,font,box,Color.FromArgb(tone,tone,tone),align|TextFormatFlags.NoPadding|TextFormatFlags.NoPrefix|TextFormatFlags.SingleLine|TextFormatFlags.VerticalCenter|TextFormatFlags.EndEllipsis);
    }
    protected sealed class KeyButton : Button {
        readonly int kind;
        public bool Restore;
        public float Zoom=1;
        bool hovered,down;
        float blend;
        public KeyButton(string title,int id){
            kind=id;Text=id==0?title:"";AccessibleName=title;AccessibleRole=AccessibleRole.PushButton;
            Cursor=Cursors.Hand;FlatStyle=FlatStyle.Flat;FlatAppearance.BorderSize=0;
            UseVisualStyleBackColor=false;BackColor=Color.Black;ForeColor=Color.White;
            SetStyle(ControlStyles.UserPaint|ControlStyles.AllPaintingInWmPaint|ControlStyles.OptimizedDoubleBuffer,true);
        }
        internal void Animate(bool instant){
            float target=hovered&&Enabled?1:0;
            if(target==blend)return;
            blend=instant?target:blend+(target-blend)*.48f;
            if(Math.Abs(target-blend)<.03)blend=target;
            Invalidate();
        }
        protected override void OnMouseEnter(EventArgs e){hovered=true;base.OnMouseEnter(e);}
        protected override void OnMouseLeave(EventArgs e){down=hovered=false;base.OnMouseLeave(e);}
        protected override void OnMouseDown(MouseEventArgs e){down=true;base.OnMouseDown(e);Invalidate();}
        protected override void OnMouseUp(MouseEventArgs e){down=false;base.OnMouseUp(e);Invalidate();}
        protected override void OnPaint(PaintEventArgs e){
            var g=e.Graphics;g.Clear(Color.Black);g.SmoothingMode=SmoothingMode.AntiAlias;
            var r=ClientRectangle;r.Inflate(-1,-1);
            int tone=kind==0?(down?177:255-(int)(30*blend)):(down?61:(int)(42*blend));
            using(var shape=Round(r,kind==0?Height/2:(int)(10*Zoom)))
            using(var bg=new SolidBrush(Color.FromArgb(tone,tone,tone))){
                g.FillPath(bg,shape);
                if(Focused&&ShowFocusCues){using(var p=new Pen(Color.Gray,2))g.DrawPath(p,shape);}
            }
            if(kind==0){
                var textBox=r;textBox.X+=(int)(19*Zoom);textBox.Width-=(int)(56*Zoom);
                LabelAt(g,Text,Font,Enabled?8:77,textBox,TextFormatFlags.Left);
            }
            g.TranslateTransform(kind==0?Width-26*Zoom+blend*2*Zoom:Width/2f,Height/2f);
            g.ScaleTransform(Zoom,Zoom);
            using(var pen=new Pen(kind==0?Color.Black:Enabled?Color.White:Color.DimGray,1.55f){LineJoin=LineJoin.Round,StartCap=LineCap.Round,EndCap=LineCap.Round}){
                switch(kind){
                    case 0:g.DrawLine(pen,-7,0,6,0);g.DrawLines(pen,new[]{new Point(1,-5),new Point(6,0),new Point(1,5)});break;
                    case 1:g.DrawLines(pen,new[]{new Point(3,-6),new Point(-3,0),new Point(3,6)});break;
                    case 2:
                        pen.Width=1.7f;
                        using(var arrow=new GraphicsPath()){
                            arrow.AddArc(-7f,-7f,14f,14f,16f,299f);
                            arrow.AddLine(4.95f,-4.95f,7.25f,-2.65f);
                            g.DrawPath(pen,arrow);
                        }
                        g.DrawLines(pen,new[]{new PointF(7.25f,-7.8f),new PointF(7.25f,-2.65f),new PointF(2.1f,-2.65f)});
                        break;
                    case 3:g.DrawLine(pen,-6,0,6,0);break;
                    case 4:if(!Restore)g.DrawRectangle(pen,-5,-5,10,10);else{g.DrawRectangle(pen,-6,-3,9,9);g.DrawLines(pen,new[]{new Point(-3,-6),new Point(6,-6),new Point(6,3)});}break;
                    case 5:g.DrawLine(pen,-5,-5,5,5);g.DrawLine(pen,-5,5,5,-5);break;
                }
            }
        }
    }
    KeyButton[] keys;
    protected LoginFrame(string name,bool isPopup=false){
        child=isPopup;
        if(!child)Brand.AboveDiscord(this);
        service=name; Text=name+" 로그인 · Musicord";AccessibleName=Text;
        Icon=Brand.WindowIcon;
        FormBorderStyle=FormBorderStyle.None;AutoScaleMode=AutoScaleMode.None;StartPosition=FormStartPosition.CenterScreen;
        BackColor=Color.Black;ForeColor=Color.White;
        SetStyle(ControlStyles.AllPaintingInWmPaint|ControlStyles.UserPaint|ControlStyles.OptimizedDoubleBuffer|ControlStyles.ResizeRedraw,true);
        using(var g=CreateGraphics())scale=g.DpiX/96f;
        var area=Screen.FromPoint(Cursor.Position).WorkingArea;
        scale=Math.Min(scale,Math.Min(area.Width/680f,area.Height/530f));
        brand=Face("Segoe UI",21,true);heading=Face("Segoe UI",32,true);subhead=Face("Malgun Gothic",27,true);
        body=Face("Malgun Gothic",14,false);caption=Face("Malgun Gothic",13,true);
        MinimumSize=new Size(U(640),U(500));
        ClientSize=new Size(Math.Min(area.Width-U(38),U(1296)),Math.Min(area.Height-U(38),U(790)));
        if(child){
            StartPosition=FormStartPosition.CenterParent;ShowInTaskbar=false;
            ClientSize=new Size(Math.Min(area.Width-U(26),U(680)),Math.Min(area.Height-U(28),U(800)));
            Text=name+" · 계정 로그인";AccessibleName=Text;
            done.Visible=false;
        }
        domain.Font=Face("Segoe UI",14,true);domain.AccessibleName="현재 접속 주소";
        auth.AccessibleName=name+" 로그인 페이지";
        Controls.Add(auth);Controls.Add(domain);
        if(!child){
            foreach(var label in new[]{success,closingHint}){
                label.Visible=false;label.BackColor=Color.Black;label.TextAlign=ContentAlignment.MiddleCenter;
                label.AccessibleRole=AccessibleRole.StaticText;Controls.Add(label);
            }
            success.Text=CompleteText;success.Font=subhead;success.ForeColor=Color.White;
            closingHint.Font=body;closingHint.Step(0,false);
        }
        keys=new[]{done,back,refresh,mini,expand,exit};
        for(int i=0;i<keys.Length;i++){
            var k=keys[i];k.Zoom=scale;k.Font=caption;k.TabIndex=i+1;Controls.Add(k);
            if(i>0)hints.SetToolTip(k,k.AccessibleName);
        }
        back.Enabled=false;
        back.Click+=(s,e)=>{if(auth.CoreWebView2!=null&&auth.CoreWebView2.CanGoBack)auth.GoBack();};
        refresh.Click+=async(s,e)=>{
            var core=auth.CoreWebView2;if(core==null)return;
            try{
                if(core.IsSuspended)core.Resume();
                await core.CallDevToolsProtocolMethodAsync("Page.reload","{\"ignoreCache\":true}");
            }catch(Exception){try{core.Reload();}catch(InvalidOperationException){Notice("창을 다시 열어 주세요.");}catch(COMException){Notice("창을 다시 열어 주세요.");}}
        };
        mini.Click+=(s,e)=>WindowState=FormWindowState.Minimized;
        expand.Click+=(s,e)=>ToggleSize();
        exit.Click+=(s,e)=>Close();
        Resize+=(s,e)=>Arrange();
        VisibleChanged+=(s,e)=>{orphanSince=0;if(Visible){Arrange();ticker.Start();}else {ticker.Stop();ClosePopup();}};
        ticker.Tick+=(s,e)=>{
            if(WindowState==FormWindowState.Minimized)return;
            CheckLoginInput();
            foreach(var k in keys)k.Animate(!motion);
            if(linked){
                closingHint.Step(Now-linkedAt,motion);
                if(motion)Invalidate(SealBox());
                return;
            }
            if(motion&&Wide&&Form.ActiveForm==this)Invalidate(WaveBox());
            if(motion&&loading)Invalidate(new Rectangle(auth.Left,auth.Top-U(4),auth.Width,U(4)));
            if(note!=""&&Now>noticeEnd){note="";Invalidate();}
        };
        if(!motion)ticker.Interval=100;
        Shown+=(s,e)=>{int pref=2;try{DwmSetWindowAttribute(Handle,33,ref pref,4);}catch(EntryPointNotFoundException){}};
        Arrange();
    }
    void ToggleSize(){
        var screen=Screen.FromControl(this);var work=screen.WorkingArea;work.Offset(-screen.Bounds.X,-screen.Bounds.Y);MaximizedBounds=work;
        WindowState=WindowState==FormWindowState.Maximized?FormWindowState.Normal:FormWindowState.Maximized;
    }
    protected void ShowInWorkArea(){
        bool newlyOpened=!Visible;
        if(WindowState!=FormWindowState.Normal)WindowState=FormWindowState.Normal;
        var area=Screen.FromPoint(Cursor.Position).WorkingArea;
        if(newlyOpened||!area.Contains(Bounds)){
            StartPosition=FormStartPosition.Manual;
            int w=Math.Min(Width,area.Width),h=Math.Min(Height,area.Height);
            SetBounds(area.Left+(area.Width-w)/2,area.Top+(area.Height-h)/2,w,h);
        }
        if(newlyOpened)Show();
        BringToFront();Activate();
    }
    protected override void WndProc(ref Message m){
        if(m.Msg==0x84&&scale>0&&WindowState!=FormWindowState.Minimized){
            var p=PointToClient(MousePosition);
            if(WindowState==FormWindowState.Normal){
                int d=U(6);bool l=p.X<d,r=p.X>=ClientSize.Width-d,t=p.Y<d,b=p.Y>=ClientSize.Height-d;
                int n=t?(l?13:r?14:12):b?(l?16:r?17:15):l?10:r?11:0;
                if(n!=0){m.Result=new IntPtr(n);return;}
            }
            if(p.Y<top&&GetChildAtPoint(p)==null){m.Result=new IntPtr(2);return;}
        }
        if(m.Msg==0xA3&&m.WParam.ToInt32()==2){ToggleSize();return;}
        base.WndProc(ref m);
    }
    void Arrange(){
        if(keys==null||WindowState==FormWindowState.Minimized)return;
        int w=ClientSize.Width,h=ClientSize.Height;
        pad=U(14);top=U(66);rail=!child&&w>=U(1090)&&h>=U(605)?U(278):0;
        int start=Wide?rail:pad,bot=Wide?pad:child?U(52):U(73);
        var box=new Rectangle(start,top,Math.Max(40,w-start-pad),Math.Max(40,h-top-bot));
        if(auth.Bounds!=box||auth.Region==null){
            auth.Bounds=box;
            using(var path=Round(auth.ClientRectangle,U(14))){var old=auth.Region;auth.Region=new Region(path);if(old!=null)old.Dispose();}
        }
        if(!child&&service=="SoundCloud"&&auth.CoreWebView2!=null){
            var zoom=Math.Max(.78,Math.Min(1.0,box.Width/(double)U(1024)));
            if(Math.Abs(zoom-auth.ZoomFactor)>.008)auth.ZoomFactor=zoom;
        }
        int right=w-pad;
        for(int i=5;i>=3;i--){right-=U(39);keys[i].SetBounds(right,U(14),U(37),U(37));}
        expand.Restore=WindowState==FormWindowState.Maximized;
        expand.AccessibleName=expand.Restore?"이전 크기로":"최대화";hints.SetToolTip(expand,expand.AccessibleName);
        int left=Wide?rail:U(171);
        back.SetBounds(left,U(14),U(35),U(37));refresh.SetBounds(left+U(38),U(14),U(35),U(37));
        int cap=Math.Max(50,Math.Min(U(348),right-left-U(112)));
        domain.SetBounds((left+U(77)+right-cap)/2,U(19),cap,U(27));
        if(Wide)done.SetBounds(U(26),h-U(76),rail-U(52),U(48));
        else done.SetBounds(w-U(182),h-U(56),U(166),U(42));
        if(!child){
            success.SetBounds(pad,h/2+U(12),w-2*pad,U(50));
            closingHint.SetBounds(pad,h/2+U(64),w-2*pad,U(30));
        }
        Invalidate();
    }
    protected void BindLocation(CoreWebView2 core){
        Arrange();ShowAddress(core.Source);
        core.NewWindowRequested+=OnNewWindow;
        core.SourceChanged+=(s,e)=>ShowAddress(core.Source);
        core.HistoryChanged+=(s,e)=>back.Enabled=core.CanGoBack;
        core.NavigationStarting+=(s,e)=>{loading=true;pageFailed=false;navStart=Now;Invalidate();};
        core.NavigationCompleted+=(s,e)=>{
            loading=false;ShowAddress(core.Source);Invalidate();
            bool guestPage=!child&&service=="SoundCloud"&&e.HttpStatusCode==401&&core.Source.StartsWith("https://soundcloud.com/",StringComparison.Ordinal);
            if(!e.IsSuccess&&!guestPage&&e.WebErrorStatus!=CoreWebView2WebErrorStatus.OperationCanceled&&e.WebErrorStatus!=CoreWebView2WebErrorStatus.ConnectionAborted){pageFailed=true;Invalidate();}
        };
        core.ProcessFailed+=(s,e)=>{loading=false;pageFailed=true;Invalidate();};
    }
    void ShowAddress(string url){
        Uri uri;
        if(child){
            blankChild=String.IsNullOrEmpty(url)||url=="about:blank";
            auth.Visible=!blankChild;
            Invalidate();
        }
        domain.Text=Uri.TryCreate(url,UriKind.Absolute,out uri)&&uri.Scheme=="https"?"https://"+uri.Authority:"연결 중…";
        hints.SetToolTip(domain,domain.Text);
    }
    protected void ChangeMode(bool value){
        linked=false;changing=value;note="";
        ticker.Interval=motion?33:100;
        success.Hide();closingHint.Hide();
        auth.Show();domain.Show();back.Show();refresh.Show();done.Show();
        Text=AccessibleName=service+" 로그인 · Musicord";
        done.Text=done.AccessibleName=value?"계정 변경 완료":"로그인 확인";
        done.Enabled=true;Invalidate();
    }
    protected void Notice(string text){note=text;noticeEnd=Now+4;Invalidate();}
    protected void Connected(){
        if(child||linked)return;
        linked=true;note="";loading=false;
        ClosePopup();
        auth.Hide();domain.Hide();back.Hide();refresh.Hide();done.Hide();
        Text=AccessibleName=service+" · Musicord · "+CompleteText;
        linkedAt=Now;
        ticker.Interval=motion?15:100;
        closingHint.Step(0,motion);
        success.Show();closingHint.Show();
        if(WindowState==FormWindowState.Minimized)WindowState=FormWindowState.Normal;
        Refresh();
    }
    protected int FinishDelay{get{return 3000;}}
    Rectangle SealBox(){return new Rectangle(ClientSize.Width/2-U(46),ClientSize.Height/2-U(98),U(92),U(92));}
    void DrawSeal(Graphics g){
        var box=SealBox();box.Inflate(-U(5),-U(5));
        double elapsed=Now-linkedAt;
        float part=motion?(float)Math.Min(1,elapsed*1000/FinishDelay):1f;
        float stroke=motion?Smooth(elapsed/.39):1f;
        using(var edge=new Pen(Color.FromArgb(65,65,69),U(3)))
        using(var check=new Pen(Color.White,U(4)){StartCap=LineCap.Round,EndCap=LineCap.Round,LineJoin=LineJoin.Round}){
            g.DrawEllipse(edge,box);
            if(part>0)g.DrawArc(check,box,-90,360*part);
            int x=box.Left+box.Width/2,y=box.Top+box.Height/2;
            var a=new PointF(x-U(17),y);
            var b=new PointF(x-U(4),y+U(12));
            var c=new PointF(x+U(18),y-U(12));
            if(stroke<.35f){
                float k=stroke/.35f;
                g.DrawLine(check,a,new PointF(a.X+(b.X-a.X)*k,a.Y+(b.Y-a.Y)*k));
            }else{
                float k=(stroke-.35f)/.65f;
                g.DrawLines(check,new[]{a,b,new PointF(b.X+(c.X-b.X)*k,b.Y+(c.Y-b.Y)*k)});
            }
        }
    }
    Rectangle WaveBox(){
        int h=ClientSize.Height,margin=U(1);
        int start=Math.Min(U(153),h/2-U(161))+U(165);
        int end=h-U(130);
        int height=Math.Max(1,Math.Min(end-start,U(238)));
        return new Rectangle(margin,(start+end-height)/2,rail-2*margin,height);
    }
    void DrawWave(Graphics g,Rectangle r,double t){
        var state=g.Save();g.SetClip(r);
        using(var pen=new Pen(Color.White,scale)){
            for(int j=0;j<33;j++){
                double d=j/32.0;
                int luminance=(int)(68+184*Math.Pow(1-d,.85));
                pen.Color=Color.FromArgb(luminance,luminance,luminance);
                for(int i=0;i<line.Length;i++){
                    double x=i/(double)(line.Length-1);
                    double amp=Math.Pow(Math.Sin(Math.PI*x),1.24);
                    double y=.5+(.23*Math.Sin(7*x-2*d+t*.62)+.103*Math.Sin(13*x+3*d-t*.85)+.32*(d-.5))*amp;
                    line[i]=new PointF(r.Left+(float)(x*r.Width),r.Top+(float)(y*r.Height));
                }
                g.DrawLines(pen,line);
            }
        }
        g.Restore(state);
    }
    protected override void OnPaint(PaintEventArgs e){
        var g=e.Graphics;g.SmoothingMode=SmoothingMode.AntiAlias;
        int w=ClientSize.Width,h=ClientSize.Height;
        using(var p=new Pen(Color.FromArgb(47,47,49)))g.DrawRectangle(p,0,0,w-1,h-1);
        Brand.Draw(g,U(14),U(10),U(46));
        LabelAt(g,"Musicord",brand,255,new Rectangle(U(61),0,U(107),top),TextFormatFlags.Left);
        if(linked){DrawSeal(g);return;}
        if(blankChild){
            LabelAt(g,"계정 연결 확인 중…",body,190,new Rectangle(0,top,w,h-2*top),TextFormatFlags.HorizontalCenter);
            return;
        }
        var field=domain.Bounds;field.Inflate(U(10),U(4));
        using(var path=Round(field,field.Height/2))using(var brush=new SolidBrush(domain.BackColor)){
            g.FillPath(brush,path);using(var pen=new Pen(Color.FromArgb(48,48,50)))g.DrawPath(pen,path);
        }
        var rect=auth.Bounds;rect.Inflate(1,1);
        using(var path=Round(rect,U(14)))using(var pen=new Pen(Color.FromArgb(45,45,47)))g.DrawPath(pen,path);
        if(loading){
            double frac=motion?.5-.5*Math.Cos((Now-navStart)*3):.5;
            int size=auth.Width/5;
            g.FillRectangle(Brushes.White,auth.Left+(int)((auth.Width-size)*frac),top-U(4),size,U(2));
        }
        if(Wide){
            int y=Math.Min(U(153),h/2-U(161)),x=U(26);
            LabelAt(g,service,heading,255,new Rectangle(x,y,rail-x-U(6),U(47)),TextFormatFlags.Left);
            LabelAt(g,linked?"연결 완료":changing?"계정 변경":"계정 연결",subhead,255,new Rectangle(x,y+U(43),rail-x,U(43)),TextFormatFlags.Left);
            LabelAt(g,changing?"계정을 바꾼 후 아래 버튼을":"로그인하면 이 창이 닫히고",body,175,new Rectangle(x,y+U(105),rail-x,U(24)),TextFormatFlags.Left);
            LabelAt(g,changing?"눌러 주세요.":"Discord에서 곡을 고를 수 있어요.",body,175,new Rectangle(x,y+U(128),rail-x,U(24)),TextFormatFlags.Left);
            if(e.ClipRectangle.IntersectsWith(WaveBox()))DrawWave(g,WaveBox(),motion?Now:1.2);
        }
        if(child){
            string hint=note!=""?note:service=="SoundCloud"?"Google 로그인이 제한되면 이 창을 닫고 SoundCloud 이메일로 로그인하세요.":"로그인이 끝나면 원래 창으로 돌아갑니다.";
            LabelAt(g,hint,body,192,new Rectangle(U(17),h-U(51),w-U(34),U(48)),TextFormatFlags.HorizontalCenter);
            return;
        }
        int sx=U(27),sy=Wide?h-U(108):h-U(35);
        using(var b=new SolidBrush(linked?Color.White:Color.FromArgb(160,160,162)))g.FillEllipse(b,sx,sy-U(3),U(6),U(6));
        string message=linked?"Discord에 연결했어요":note!=""?note:loading?"페이지 불러오는 중":pageFailed?"로딩 실패 · 새로고침":changing?"계정 변경 대기 중":"로그인 대기 중";
        if(!Wide)message=service+"  ·  "+message;
        LabelAt(g,message,body,206,new Rectangle(sx+U(15),sy-U(14),Wide?rail-U(47):done.Left-U(47),U(28)),TextFormatFlags.Left);
    }
    protected override void Dispose(bool disposing){
        if(disposing){ClosePopup();ticker.Dispose();hints.Dispose();brand.Dispose();body.Dispose();caption.Dispose();heading.Dispose();subhead.Dispose();domain.Font.Dispose();}
        base.Dispose(disposing);
    }
}






