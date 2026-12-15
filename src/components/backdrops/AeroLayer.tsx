import type { CSSProperties } from "react";

// Warstwa tla motywu ladowana leniwie przez ThemeBackdrop (osobny chunk na motyw).

// Bokeh rozrzucony recznie (a nie losowo), zeby uklad byl stabilny miedzy
// podstronami i nie skakal przy kazdej nawigacji.
const BOKEH = [
  { x: "8%", y: "18%", s: "90px", d: "14s", delay: "-2s" },
  { x: "78%", y: "12%", s: "140px", d: "18s", delay: "-6s" },
  { x: "62%", y: "62%", s: "70px", d: "12s", delay: "-1s" },
  { x: "20%", y: "70%", s: "120px", d: "20s", delay: "-9s" },
  { x: "88%", y: "78%", s: "60px", d: "11s", delay: "-4s" },
  { x: "40%", y: "34%", s: "50px", d: "16s", delay: "-7s" },
  { x: "4%", y: "48%", s: "40px", d: "13s", delay: "-3s" },
  { x: "52%", y: "86%", s: "100px", d: "22s", delay: "-11s" },
  { x: "70%", y: "38%", s: "36px", d: "10s", delay: "-5s" },
  { x: "30%", y: "8%", s: "64px", d: "17s", delay: "-8s" },
];

const AeroLayer = () => (
  <>
    <div className="aero-sky" />
    <div className="aero-ribbon aero-ribbon-1" />
    <div className="aero-ribbon aero-ribbon-2" />
    {BOKEH.map((b, i) => (
      <span
        key={i}
        className="aero-bokeh"
        style={{ "--x": b.x, "--y": b.y, "--s": b.s, "--d": b.d, "--delay": b.delay } as CSSProperties}
      />
    ))}
  </>
);

export default AeroLayer;
