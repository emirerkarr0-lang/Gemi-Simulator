import { useState, useEffect, useRef } from "react";
import {
  ArrowDownToLine,
  FileArchive,
  Box,
  Search,
  SlidersHorizontal,
  Check,
  ChevronRight,
  ChevronLeft,
  Maximize,
  Minimize,
  RotateCcw,
  Rotate3d,
  Plus,
  Minus,
  Sailboat,
  Ship,
  Triangle,
  HardDrive,
  MoveHorizontal,
  MoveVertical,
  Info,
  X,
  ExternalLink,
  Menu,
  CircleCheck,
  Pause,
  Download,
  Waves,
} from "lucide-react";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import rows from "./fleet.json";
import { studio } from "../studio.js";
const tr = (n: number) => n.toLocaleString("tr-TR"),
  size = (s: ShipData) => tr(+(s.bytes / 1048576).toFixed(2)) + " MB",
  label = (s: ShipData) => (s.kind === "sail" ? "Yelkenli" : "Motorlu");
type ShipData = (typeof rows)[number];
const legacy = "https://01a28dbc-c23a-75bb-992a-81032f54968b.arena.site/";
function Logo() {
  return (
    <svg
      viewBox="0 0 55 53"
      fill="currentColor"
      width="48"
      height="48"
      aria-hidden="true"
    >
      <path d="M28 1v35h-1V2zm-2 5Q17 16 4 31l21-5q-4-8 1-20M30 6q10 8 18 22l-18-3q6-7 0-19M25 28 4 34l20 1q-1-3 1-7m5-1 19 4 4 5-24-1q3-4 1-8M1 36q23 5 53 1l-8 7q-7-3-15 0t-15 0l-7-1zM29 1q6-2 10 2l-10 1zM2 49q8-6 17-3t14 0q10-3 20 2-10-2-17 1t-18 0q-7-3-16 0" />
    </svg>
  );
}
function Preview({ ship }: { ship: ShipData }) {
  const canvas = useRef<HTMLCanvasElement>(null),
    actions = useRef({
      zoom: 1,
      angle: 1.17,
      pitch: 0.155,
      dirty: true,
      auto: false,
    }),
    [auto, setAuto] = useState(false),
    [sea, setSea] = useState(true),
    [state, setState] = useState("loading");
  const view = useRef<any>(null);
  useEffect(() => {
    let gone = false,
      frame = 0,
      last = 0;
    const el = canvas.current!,
      a = actions.current;
    let viewer;
    try {
      viewer = studio(el);
    } catch {
      setState("error");
      return;
    }
    view.current = viewer;
    viewer.water(ship, true);
    const resize = new ResizeObserver(() => {
      a.dirty = true;
    });
    resize.observe(el);
    const draw = (time: number) => {
      if (gone) return;
      if (a.auto) {
        a.angle += Math.min(time - last, 45) * 0.00025;
        a.dirty = true;
      }
      last = time;
      if (a.dirty) {
        const scale = Math.min(2, window.devicePixelRatio || 1);
        viewer.draw(
          Math.max(1, Math.round(el.clientWidth * scale)),
          Math.max(1, Math.round(el.clientHeight * scale)),
          a.angle,
          a.pitch,
          a.zoom,
        );
        a.dirty = false;
      }
      frame = requestAnimationFrame(draw);
    };
    new GLTFLoader().load(
      ship.file,
      (g) => {
        if (gone) return;
        viewer.show(g.scene);
        a.dirty = true;
        draw(0);
        setState("ok");
      },
      undefined,
      () => {
        if (!gone) setState("error");
      },
    );
    return () => {
      gone = true;
      resize.disconnect();
      cancelAnimationFrame(frame);
      viewer.dispose();
    };
  }, [ship]);
  const a = actions.current;
  function zoom(v: number) {
    a.zoom = Math.max(0.48, Math.min(3.6, a.zoom * v));
    a.dirty = true;
  }
  const touches = useRef(new Map<number, number[]>());
  const pts = touches.current;
  const gap = () => {
    const [u, v] = Array.from(pts.values());
    return Math.hypot(u[0] - v[0], u[1] - v[1]);
  };
  return (
    <>
      <canvas
        aria-label={ship.name + " etkileşimli 3D model"}
        ref={canvas}
        onWheel={(e) => zoom(Math.exp(-e.deltaY * 0.001))}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          pts.set(e.pointerId, [e.clientX, e.clientY]);
          a.auto = false;
          setAuto(false);
        }}
        onLostPointerCapture={(e) => pts.delete(e.pointerId)}
        onPointerMove={(e) => {
          let p = pts.get(e.pointerId);
          if (!p) return;
          let dist = pts.size === 2 ? gap() : 0;
          pts.set(e.pointerId, [e.clientX, e.clientY]);
          if (dist) {
            zoom(gap() / dist);
            return;
          }
          a.angle -= (e.clientX - p[0]) * 0.008;
          a.pitch = Math.min(
            1.49,
            Math.max(sea ? 0.03 : -1.49, a.pitch + (e.clientY - p[1]) * 0.006),
          );
          a.dirty = true;
        }}
      />
      {state !== "ok" && (
        <div className="fallback">
          <img src={`thumb/${ship.id}.webp`} />
          {state === "error" && (
            <small>3D açılamadı · Model görseli gösteriliyor</small>
          )}
        </div>
      )}
      {state === "ok" && (
        <div className="toolbar pane">
          <button
            title={auto ? "Durdur" : "Otomatik döndür"}
            className={auto ? "on" : ""}
            onClick={() => {
              a.auto = !auto;
              setAuto(!auto);
            }}
          >
            {auto ? <Pause /> : <Rotate3d />}
          </button>
          <i />
          <button title="Uzaklaştır" onClick={() => zoom(0.85)}>
            <Minus />
          </button>
          <button title="Yakınlaştır" onClick={() => zoom(1 / 0.85)}>
            <Plus />
          </button>
          <i />
          <button
            title="Görünümü sıfırla"
            onClick={() => {
              Object.assign(a, {
                zoom: 1,
                angle: 1.17,
                pitch: 0.155,
                dirty: true,
                auto: false,
              });
              setAuto(false);
            }}
          >
            <RotateCcw />
          </button>
          <button
            title={sea ? "Su altı gövdesini göster" : "Su hattını göster"}
            className={sea ? "on" : ""}
            onClick={() => {
              view.current.water(ship, !sea);
              if (!sea) a.pitch = Math.max(0.03, a.pitch);
              a.dirty = true;
              setSea(!sea);
            }}
          >
            <Waves />
          </button>
        </div>
      )}
    </>
  );
}
function fold(text: string) {
  return text
    .toLocaleLowerCase("tr")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/ı/g, "i");
}
export default function App() {
  const [id, select] = useState(0),
    [search, query] = useState(""),
    [filter, setFilter] = useState(""),
    [filters, toggle] = useState(false),
    [full, expand] = useState(false),
    [menu, open] = useState(false),
    [info, detail] = useState(false);
  const ship = rows[id],
    filtered = rows.filter(
      (s) =>
        (!filter || filter === s.kind) &&
        fold(s.name + " " + s.id + " " + s.key).includes(fold(search.trim())),
    );
  const pick = (n: number) => {
    select(n);
    open(false);
    toggle(false);
  };
  function step(d: number) {
    const list = filtered.length ? filtered : rows,
      idx = list.indexOf(ship);
    pick(list[idx < 0 ? 0 : (idx + d + list.length) % list.length].id);
  }
  useEffect(() => {
    document
      .querySelector(".ship.selected")
      ?.scrollIntoView({ block: "nearest" });
  }, [id, menu]);
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.key === "Escape") {
        detail(false);
        expand(false);
        open(false);
        toggle(false);
      }
      if (e.target instanceof HTMLInputElement || info) return;
      if (e.key === "ArrowRight") step(1);
      if (e.key === "ArrowLeft") step(-1);
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  const stats = [
    [MoveHorizontal, "Uzunluk", tr(ship.L) + " m"],
    [MoveVertical, "Genişlik", tr(ship.B) + " m"],
    [Triangle, "Üçgen", tr(ship.triangles)],
    [HardDrive, "Dosya boyutu", size(ship)],
  ] as const;
  return (
    <div className={"app " + (full ? "full " : "") + (menu ? "menu" : "")}>
      <header className="flex items-center">
        <button className="mobile" title="Galeri" onClick={() => open(true)}>
          <Menu />
        </button>
        <div className="brand">
          <Logo />
          <strong>
            Tersane <em>3D</em>
          </strong>
        </div>
        <span className="sub">Gemi Simulator</span>
        <div className="progress">
          <div>
            Üretim durumu{" "}
            <b>
              {rows.length} / {rows.length}
            </b>
          </div>
          <progress
            max={rows.length}
            value={rows.filter((s) => !s.errors).length}
          />
        </div>
        <a className="zip" href="filo.zip" download>
          <FileArchive size={19} />
          <span>Tümünü İndir </span>(ZIP)
        </a>
      </header>
      {menu && <div className="shade" onClick={() => open(false)} />}
      <aside>
        <div className="asideTop">
          <h2>
            Gemi Galerisi <small>{filtered.length}</small>
            <button
              className="mobile ml-auto"
              title="Kapat"
              onClick={() => open(false)}
            >
              <X />
            </button>
          </h2>
          <div className="flex gap-2">
            <label>
              <Search size={18} />
              <input
                placeholder="Gemi ara..."
                value={search}
                onChange={(e) => query(e.target.value)}
              />
              {search && (
                <button title="Temizle" onClick={() => query("")}>
                  <X size={16} />
                </button>
              )}
            </label>
            <button
              className={"filter " + (filter || filters ? "on" : "")}
              title="Sınıfa göre filtrele"
              onClick={() => toggle(!filters)}
            >
              <SlidersHorizontal size={17} />
            </button>
          </div>
          {filters && (
            <section className="filters">
              {["", "sail", "engine"].map((c, j) => (
                <button
                  key={j}
                  onClick={() => {
                    setFilter(c);
                    toggle(false);
                  }}
                >
                  {["Tüm gemiler", "Yelkenli", "Motorlu"][j]}
                  {c === filter && <Check size={16} />}
                </button>
              ))}
            </section>
          )}
        </div>
        <nav>
          {filtered.map((s) => (
            <button
              key={s.id}
              onClick={() => pick(s.id)}
              className={"ship " + (s === ship ? "selected" : "")}
              aria-pressed={s === ship}
            >
              <img alt="" src={`thumb/${s.id}.webp`} />
              <span>
                <b>{s.name}</b>
                <small>
                  {label(s)} <u>·</u> {tr(s.L)} m
                </small>
              </span>
              <CircleCheck strokeWidth={1.8} size={16} />
            </button>
          ))}
          {filtered.length === 0 && (
            <div className="empty">
              Gemi bulunamadı
              <button
                onClick={() => {
                  query("");
                  setFilter("");
                }}
              >
                Filtreleri temizle
              </button>
            </div>
          )}
        </nav>
      </aside>
      <main onClick={() => toggle(false)}>
        <div className="stage">
          <Preview key={id} ship={ship} />
          <div className="caption">
            <div className="number">
              <i /> MODEL {String(id + 1).padStart(2, "0")}{" "}
              <span>/ {rows.length}</span>
            </div>
            <h1>{ship.name}</h1>
            <div className="meta">
              {ship.kind === "sail" ? <Sailboat /> : <Ship />}
              {label(ship)} <i /> ID: {id}
            </div>
          </div>
          <div className="corner">
            <button
              className="pane"
              title="Model bilgileri"
              onClick={() => detail(true)}
            >
              <Info />
            </button>
            <button
              className="pane"
              title={full ? "Küçült" : "Tam ekran"}
              onClick={() => expand(!full)}
            >
              {full ? <Minimize /> : <Maximize />}
            </button>
          </div>
          {filtered.length !== 1 && (
            <>
              <button
                className="prev pane"
                title="Önceki gemi"
                onClick={() => step(-1)}
              >
                <ChevronLeft />
              </button>
              <button
                className="next pane"
                title="Sonraki gemi"
                onClick={() => step(1)}
              >
                <ChevronRight />
              </button>
            </>
          )}
        </div>
        <footer>
          {stats.map(([Icon, text, value]) => (
            <div className="stat" key={text}>
              <Icon />
              <span>
                <small>{text}</small>
                <strong>{value}</strong>
              </span>
            </div>
          ))}
          <a href={ship.file} download className="download">
            <Download size={19} />
            GLB İndir
          </a>
        </footer>
      </main>
      {info && (
        <div className="overlay" onClick={() => detail(false)}>
          <article
            role="dialog"
            aria-label="Model bilgileri"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              className="close"
              title="Kapat"
              onClick={() => detail(false)}
            >
              <X />
            </button>
            <Box />
            <h2>{ship.name}</h2>
            {Object.entries({
              "Gemi ID": ship.id,
              "Model anahtarı": ship.key,
              Sınıf: label(ship) + " · " + ship.kind,
              Prestij: "P" + ship.prestige,
              Materyal: ship.materials + " PBR",
              Dosya: ship.file,
              GLTFLoader: "Doğrulandı",
            }).map(([k, v]) => (
              <p key={k}>
                {k}
                <b>{v}</b>
              </p>
            ))}
            <a href="Entegrasyon.txt" download>
              <ArrowDownToLine /> Entegrasyon raporu
            </a>
            <a href={legacy} target="_blank" rel="noreferrer">
              <ExternalLink /> Önceki tersane · Kara Sancak
            </a>
          </article>
        </div>
      )}
    </div>
  );
}
