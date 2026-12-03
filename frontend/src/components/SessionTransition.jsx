import { forwardRef, useImperativeHandle, useRef, useState } from "react";
import { motionConfig } from "../motion.config";

const config = motionConfig.session;
const wait = (milliseconds) => new Promise((resolve) => window.setTimeout(resolve, milliseconds));

const SessionTransition = forwardRef(function SessionTransition(_props, ref) {
  const rootRef = useRef(null);
  const busyRef = useRef(false);
  const [active, setActive] = useState(false);
  const [venueName, setVenueName] = useState("");
  const [direction, setDirection] = useState("enter");
  const [announcement, setAnnouncement] = useState("");

  useImperativeHandle(ref, () => ({
    async play(type, { session, lenis, onCovered } = {}) {
      if (busyRef.current) return;
      busyRef.current = true;
      const entering = type === "session";
      const name = session?.venue_name || "SESSION DESK";
      const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      setDirection(entering ? "enter" : "exit");
      setVenueName(name);
      setAnnouncement("");
      setActive(true);
      lenis?.stop();

      let context;
      let gsap;
      const root = rootRef.current;
      const runTween = async (target, vars) => {
        if (!gsap || !context) {
          if (vars.yPercent !== undefined) target.forEach?.((element) => { element.style.transform = `translateY(${vars.yPercent}%)`; });
          if (vars.scaleY !== undefined) target.forEach?.((element) => { element.style.transform = `scaleY(${vars.scaleY})`; });
          await wait(Math.round((vars.duration || 0) * 1000));
          return;
        }
        let animation;
        context.add(() => { animation = gsap.to(target, { ...vars, ease: vars.ease || "power3.inOut" }); });
        await animation.then();
      };

      try {
        const imported = await import("gsap");
        gsap = imported.gsap || imported.default;
        if (root) context = gsap.context(() => {}, root);
      } catch { /* The CSS transition below still covers and reveals the workspace. */ }

      try {
        if (root) {
          root.dataset.phase = "cover";
          root.querySelectorAll(".transition-panel").forEach((panel) => {
            panel.style.transform = `translateY(${entering ? 105 : -105}%)`;
          });
          root.querySelectorAll(".transition-stump-fill").forEach((fill) => { fill.style.transform = "scaleY(0)"; });
        }

        const panels = root?.querySelectorAll(".transition-panel") || [];
        const fills = root?.querySelectorAll(".transition-stump-fill") || [];
        const content = root?.querySelector(".transition-content");
        const coverDuration = entering ? config.coverSeconds : config.shortCoverSeconds;
        await runTween(panels, {
          yPercent: 0,
          duration: reduceMotion ? coverDuration * .65 : coverDuration,
          stagger: reduceMotion ? 0 : config.coverStaggerSeconds,
          ease: "power3.inOut",
        });

        root.dataset.phase = "covered";
        if (content && gsap && context) {
          context.add(() => gsap.fromTo(content,
            { autoAlpha: 0, y: 16 },
            { autoAlpha: 1, y: 0, duration: .24, ease: "power3.out" }));
        } else if (content) {
          content.style.opacity = "1";
          content.style.visibility = "visible";
        }

        const operation = Promise.resolve().then(() => onCovered?.());
        const fillDuration = entering ? .42 : .22;
        const fillAnimation = runTween(fills, {
          scaleY: 1,
          transformOrigin: "bottom center",
          duration: fillDuration,
          stagger: 0,
          ease: "power2.out",
        });
        await Promise.all([operation, fillAnimation]);

        if (entering) {
          const title = root?.querySelector(".transition-title");
          if (title) title.textContent = name.toUpperCase();
        }

        root.dataset.phase = "reveal";
        const revealDuration = entering ? config.revealSeconds : config.reverseSeconds;
        if (content && gsap && context) {
          context.add(() => gsap.to(content, { autoAlpha: 0, y: -18, duration: revealDuration * .55, ease: "power2.in" }));
        }
        await runTween(panels, {
          yPercent: entering ? -110 : 110,
          duration: revealDuration,
          stagger: reduceMotion ? 0 : entering ? .06 : 0,
          ease: "power3.inOut",
        });
        context?.revert();
        setActive(false);
        lenis?.start();

        if (entering) {
          const message = `Session ${name} opened`;
          setAnnouncement(message);
          requestAnimationFrame(() => {
            const heading = document.querySelector(".workspace-shell-head h2");
            heading?.setAttribute("tabindex", "-1");
            heading?.focus({ preventScroll: true });
          });
        } else {
          requestAnimationFrame(() => { lenis?.scrollTo(0, { immediate: true }); window.scrollTo({ top: 0, behavior: "instant" }); });
        }
      } finally {
        context?.revert();
        setActive(false);
        lenis?.start();
        busyRef.current = false;
      }
    },
  }), []);

  return <>
    <div className={`session-transition ${active ? "is-active" : ""} is-${direction}`} ref={rootRef} aria-hidden={!active}>
      <div className="transition-panel" /><div className="transition-panel" /><div className="transition-panel" />
      <div className="transition-content">
        <h2 className="transition-title">{venueName.toUpperCase()}</h2>
        <div className="transition-wicket" aria-hidden="true">
          <i className="transition-stump transition-stump--leg"><b className="transition-stump-fill" /></i>
          <i className="transition-stump transition-stump--middle"><b className="transition-stump-fill" /></i>
          <i className="transition-stump transition-stump--off"><b className="transition-stump-fill" /></i>
        </div>
        <p className="transition-caption">{direction === "enter" ? "OPENING SESSION" : "SESSION CLOSED"}</p>
      </div>
    </div>
    <span className="visually-hidden" aria-live="polite">{announcement}</span>
  </>;
});

export default SessionTransition;
