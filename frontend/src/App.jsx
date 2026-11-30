import { lazy, Suspense, useEffect, useRef, useState } from "react";
import SessionConnectPage from "./pages/SessionConnectPage";
import TurfCamerasPage from "./pages/TurfCamerasPage";
import ReviewStudioPage from "./pages/ReviewStudioPage";
import RlLogsPage from "./pages/RlLogsPage";
import { useLogs } from "./hooks/useLogs";
import { useReview } from "./hooks/useReview";

const HeroCanvas = lazy(() => import("./components/HeroCanvas.jsx"));

export default function App() {
  const [session, setSession] = useState(null);
  const { latestReview, setLatestReview, startReview } = useReview();
  const { logs, addLog, clearLogs, stats } = useLogs();
  const [stage, setStage] = useState("LOCKED");
  const [logsOpen, setLogsOpen] = useState(false);
  const [preloaded, setPreloaded] = useState(false);
  const [deliveryCount, setDeliveryCount] = useState(0.1);
  const cursorRef = useRef(null);
  const lenisRef = useRef(null);

  useEffect(() => {
    const started = performance.now();
    const timer = window.setInterval(() => {
      const progress = Math.min(1, (performance.now() - started) / 1250);
      setDeliveryCount(Number((0.1 + progress * 5.5).toFixed(1)));
      if (progress === 1) window.clearInterval(timer);
    }, 24);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!logsOpen) return undefined;
    const closeOnEscape = (event) => { if (event.key === "Escape") setLogsOpen(false); };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [logsOpen]);

  useEffect(() => {
    const handlePointer = (event) => {
      if (!cursorRef.current) return;
      const cursor = cursorRef.current;
      const video = event.target.closest?.(".video-stage, .camera-tile");
      const control = event.target.closest?.(".btn, a");
      const target = control?.getBoundingClientRect();
      const x = target ? target.left + target.width / 2 + (event.clientX - target.left - target.width / 2) * .16 : event.clientX;
      const y = target ? target.top + target.height / 2 + (event.clientY - target.top - target.height / 2) * .16 : event.clientY;
      cursor.classList.toggle("is-video", Boolean(video));
      cursor.classList.toggle("is-control", Boolean(control));
      cursor.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
    };
    window.addEventListener("pointermove", handlePointer);
    return () => window.removeEventListener("pointermove", handlePointer);
  }, []);

  useEffect(() => {
    const elements = [...document.querySelectorAll("[data-reveal]")];
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || !("IntersectionObserver" in window)) {
      elements.forEach((element) => element.classList.add("is-visible"));
      return undefined;
    }
    elements.forEach((element) => element.classList.add("scroll-reveal"));
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add("is-visible");
        observer.unobserve(entry.target);
      });
    }, { threshold: 0.16, rootMargin: "0px 0px -7% 0px" });
    elements.forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, [session, stage]);

  useEffect(() => {
    let disposed = false;
    let lenis;
    let gsap;
    let ScrollTrigger;
    let cleanup;

    async function initializeMotion() {
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      const [{ default: Lenis }, gsapModule, scrollTriggerModule] = await Promise.all([
        import("lenis"), import("gsap"), import("gsap/ScrollTrigger"),
      ]);
      if (disposed) return;
      gsap = gsapModule.gsap || gsapModule.default;
      ScrollTrigger = scrollTriggerModule.ScrollTrigger || scrollTriggerModule.default;
      gsap.registerPlugin(ScrollTrigger);
      lenis = new Lenis({ duration: 1.2, easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)), smoothWheel: true, syncTouch: true, touchMultiplier: 1.15 });
      lenisRef.current = lenis;
      const tick = (time) => lenis?.raf(time * 1000);
      const onScroll = () => {
        ScrollTrigger.update();
        
      };
      lenis.on("scroll", onScroll);
      gsap.ticker.add(tick);
      gsap.ticker.lagSmoothing(0);

      const context = gsap.context(() => {
        gsap.fromTo(".statement-copy h2 span", { color: "#8c8782" }, {
          color: "#ede9e0", ease: "none",
          scrollTrigger: { trigger: ".statement-section", start: "top 66%", end: "bottom 48%", scrub: true },
        });
        gsap.utils.toArray(".pipeline-card").forEach((card, index) => gsap.fromTo(card.querySelector(".pipeline-art"),
          { clipPath: "inset(0 0 100% 0)" },
          { clipPath: "inset(0 0 0% 0)", duration: .8, ease: "power4.inOut", delay: index * .05,
            scrollTrigger: { trigger: card, start: "top 82%", toggleActions: "play none none none" } }));


      });

      cleanup = () => {
        context.revert();
        lenis?.destroy();
        lenisRef.current = null;
        gsap?.ticker.remove(tick);
      };
    }

    initializeMotion();
    return () => { disposed = true; cleanup?.(); };
  }, []);

  function handleSessionConnected(nextSession) {
    clearLogs();
    setSession(nextSession);
    setStage("CAMERAS");
    window.history.pushState({ session: true }, "", "/session");
    if (lenisRef.current) lenisRef.current.scrollTo(0, { immediate: true });
    else window.scrollTo({ top: 0, behavior: "instant" });
  }

  function resetSession() {
    setStage("LOCKED");
    setSession(null);
    setLatestReview(null);
    clearLogs();
    window.history.pushState({}, "", "/");
    setLogsOpen(false);
    if (lenisRef.current) lenisRef.current.scrollTo(0, { immediate: true });
    else window.scrollTo({ top: 0, behavior: "instant" });
  }

  if (session && stage !== "LOCKED") return <div className="site-shell session-page">
    <header className="site-nav session-nav">
      <a className="wordmark" href="/" onClick={(event) => { event.preventDefault(); resetSession(); }}>STU<span> / </span>SESSION DESK</a>
      <div className="session-page-title micro">{session.venue_name} / {session.session_code}</div>
      <div className="nav-actions"><button type="button" className="nav-logs" onClick={() => setLogsOpen(true)}>SESSION LOGS <b>{logs.length}</b></button></div>
    </header>
    <main className="session-main" aria-live="polite">
      <div className="workspace-shell-head" data-reveal="rise"><div><p className="micro section-index">LIVE WORKSPACE / {session.venue_name}</p><h2>{stage === "REVIEW" ? "DELIVERY REVIEW" : "CAMERA FEEDS"}</h2></div><span className="micro workspace-live"><i /> SESSION ACTIVE</span></div>
      <div key={`${session.session_code}-${stage}`} className="workspace-transition">
        {stage === "CAMERAS" && <TurfCamerasPage key={session.session_code} session={session} onStartReview={startReview} onExit={resetSession} onOpenReview={(review) => { setLatestReview(review); setStage("REVIEW"); }} />}
        {stage === "REVIEW" && latestReview && <ReviewStudioPage session={session} reviewFallback={latestReview} onDecisionLogged={addLog} onExit={resetSession} onBackToCameras={() => setStage("CAMERAS")} />}
      </div>
    </main>
    {logsOpen && <div className="logs-overlay" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setLogsOpen(false); }}><section className="logs-dialog" role="dialog" aria-modal="true" aria-labelledby="logs-title"><header><div><p className="micro section-index">SESSION DECISION REGISTER / {logs.length.toString().padStart(2, "0")} ENTRIES</p><h2 id="logs-title">Call logs</h2></div><button type="button" className="btn logs-close" onClick={() => setLogsOpen(false)}>CLOSE X</button></header><RlLogsPage logs={logs} stats={stats} /></section></div>}
    <div className="grain" aria-hidden="true" />
  </div>;

  return (
    <div className="site-shell">
      {!preloaded && <div className="preloader" onAnimationEnd={(event) => { if (event.target === event.currentTarget) setPreloaded(true); }} aria-hidden="true"><span className="preloader-count">{deliveryCount.toFixed(1)}</span><span className="preloader-label">OVERS / LIVE REVIEW</span><i /></div>}
      <header className="site-nav">
        <a className="wordmark" href="#top" aria-label="Smart Turf Umpire home">STU<span> / </span>REVIEW DESK</a>
        <nav aria-label="Page navigation"><a href="#system"><span>01</span> SYSTEM</a><a href="#pipeline"><span>02</span> PIPELINE</a><a href="#record"><span>03</span> CALLS ON RECORD</a></nav>
        <div className="nav-actions"><a className="nav-session" href="#login">OPEN A SESSION <b>v</b></a></div>
      </header>

      <main id="top">
        <section className="hero-section">
          <div className="hero-image" aria-hidden="true" />
          <Suspense fallback={null}><HeroCanvas /></Suspense>
          <div className="hero-grid" aria-hidden="true" />
          <div className="hero-content">
            <div className="hero-primary">
              <p className="micro hero-kicker"><span className="status-square" /> FIELD REVIEW / BOX CRICKET DECISION SYSTEM</p>
              <h1 className="hero-title"><span>SMART</span><span>TURF</span><span>UMPIRE<span className="hero-period">.</span></span></h1>
              <div className="hero-foot"><p>Every ball,<br /><em>called.</em></p><span className="micro hero-index">26 TURFS / 01-26</span></div>
            </div>
            <aside className="hero-login" id="login"><p className="micro section-index">01 / LIVE WORKSPACE</p><SessionConnectPage onSessionConnected={handleSessionConnected} /></aside>
          </div>
          <div className="hero-corner micro">NIGHT SESSION<br />REVIEW LIVE</div>
        </section>

        <section className="ticker" aria-label="Detection and review process">
          <div className="ticker-track">
            {[0, 1].map((copy) => <div className="ticker-group" key={copy} aria-hidden={copy === 1}>
              <span>BALL DETECTION <i>+</i></span><span>LIVE OBJECT TRACKING <i>+</i></span><span>CREASE CROSSING CHECK <i>+</i></span><span>WIDE LINE REVIEW <i>+</i></span><span>FRONT-FOOT CHECK <i>+</i></span><span>30 / 45 SEC CLIP BUFFER <i>+</i></span><span>HUMAN FINAL CALL <i>+</i></span><span>DECISION LOGGED <i>+</i></span>
            </div>)}
          </div>
        </section>

        <section id="system" className="statement-section section-pad" data-reveal="rise">
          <p className="micro section-index">01 / THE STANDARD</p>
          <div className="statement-copy"><h2>Every call starts<br />with <span>evidence.</span></h2><p>Multiple angles. A rolling buffer. A human umpire with the final say. Every decision enters the ledger.</p></div>
          <div className="statement-meta micro"><span>2+ CAMERA ANGLES</span><span>30 / 45 SECOND CLIPS</span><span>HUMAN FINAL CALL</span></div>
        </section>

        <section id="pipeline" className="pipeline-section section-pad" data-reveal="clip">
          <div className="section-heading"><p className="micro section-index">02 / THE PIPELINE</p><h2>Four steps.<br /><span>One delivery.</span></h2></div>
          <div className="pipeline-grid">
            {[
              ["01", "CAPTURE", "Two or more live angles", "/workspace-background.jpg", "CAM 01 / CAM 02"],
              ["02", "BUFFER", "Rolling memory. 30 or 45 seconds.", "/session-background.jpg", "REC / IN-MEMORY"],
              ["03", "ANALYSE", "Check the line. Check the crease.", "/lime-hunter-palette.jpg", "WIDE / NO-BALL"],
              ["04", "DECIDE", "The umpire makes the call.", "/workspace-pinterest.jpg", "HUMAN / FINAL"],
            ].map(([num, title, copy, image, label], index) => <article className="pipeline-card" key={num} data-reveal="rise" style={{ "--reveal-delay": `${index * 90}ms` }}>
              <div className="pipeline-art" style={{ "--panel-image": `url('${image}')` }}><span className="pipeline-number">{num}</span><span className="micro art-label">{label}</span><span className="viewfinder" /></div>
              <div className="pipeline-caption"><h3>{title}</h3><p>{copy}</p><span className="micro">PROCESS / {num}</span></div>
            </article>)}
          </div>
        </section>

        <section id="record" className="record-section section-pad" data-reveal="from-right">
          <div className="section-heading record-heading"><div><p className="micro section-index">03 / CALLS ON RECORD</p><h2>Built for<br /><span>the call.</span></h2></div><p>Live totals appear as the review desk is used.<br />The figures below are illustrative demo counters.</p></div>
          <div className="record-stats" aria-label="Illustrative demo counters">
            <div><span className="micro">MATCH REVIEWS / DEMO</span><strong><CountUp value={1284} />+</strong><small>ILLUSTRATIVE TOTAL</small></div>
            <div><span className="micro">TURF PARTNERS / DEMO</span><strong><CountUp value={26} /></strong><small>DEMO NETWORK</small></div>
            <div><span className="micro">DECISIONS RECORDED / DEMO</span><strong><CountUp value={4920} />+</strong><small>ILLUSTRATIVE TOTAL</small></div>
            <div><span className="micro">CALL OUTCOMES</span><strong><CountUp value={4} /></strong><small>WIDE / NO-BALL / FAIR / INCONCLUSIVE</small></div>
          </div>
          <p className="record-disclaimer micro">DEMO COUNTERS ONLY / NOT VERIFIED LIVE CUSTOMER OR MATCH TOTALS</p>
        </section>
      </main>

      <footer className="site-footer org-footer">
        <div className="org-footer-top"><div className="org-footer-brand"><a className="wordmark" href="#top">STU<span> / </span>REVIEW DESK</a><p>Technology for clearer calls<br />and more confident cricket.</p></div>
          <div className="org-footer-block"><span className="micro">OFFICE</span><strong>Vasinfotec</strong><p>Bhandup office<br />Mumbai, Maharashtra</p></div>
          <div className="org-footer-block"><span className="micro">CONTACT</span><a href="tel:+919321434351">+91 93214 34351</a><a href="mailto:deepagre1234@gmail.com">deepagre1234@gmail.com</a></div>
          <div className="org-footer-block"><span className="micro">EXPLORE</span><a href="#system">The system</a><a href="#pipeline">How it works</a><a href="#record">Calls on record</a></div>
        </div>
        <div className="org-footer-bottom micro"><span>SMART TURF UMPIRE</span><a href="#top">BACK TO TOP</a><span>HUMAN UMPIRE / FINAL SAY</span></div>
      </footer>
      <div className="custom-cursor" ref={cursorRef} aria-hidden="true" />
      <div className="grain" aria-hidden="true" />
    </div>
  );
}

function CountUp({ value }) {
  const [count, setCount] = useState(0);
  const ref = useRef(null);
  useEffect(() => {
    const element = ref.current;
    if (!element) return undefined;
    let frame;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      const start = performance.now();
      const duration = 1700;
      const tick = (now) => {
        const progress = Math.min(1, (now - start) / duration);
        setCount(Math.round(value * (1 - Math.pow(1 - progress, 4))));
        if (progress < 1) frame = requestAnimationFrame(tick);
      };
      frame = requestAnimationFrame(tick);
      observer.disconnect();
    }, { threshold: 0.35 });
    observer.observe(element);
    return () => { observer.disconnect(); cancelAnimationFrame(frame); };
  }, [value]);
  return <span ref={ref}>{count.toLocaleString("en-US")}</span>;
}

