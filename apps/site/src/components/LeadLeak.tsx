import { Reveal } from "./Reveal";
import { Rich } from "./Rich";
import { text, type Dict } from "@/lib/types";

export function LeadLeak({ copy }: { copy: Dict }) {
  const s1 = copy.s1 as Dict;
  const stats = s1.stats as [string, string, string, number][];
  const hot = s1.hot as [string, string, string];
  const after = s1.after as [string, string];
  const src = s1.src as Record<string, string>;
  const notes = s1.notes as string[];
  return (
    <section className="sec problem" id="problem">
      <div className="wrap">
        <Reveal className="sec-head">
          <span className="kick">{text(s1.kick)}</span>
          <h2 className="h2">{text(s1.h)}</h2>
          <p className="lede">{text(s1.lede)}</p>
        </Reveal>
        <div className="leak">
          <Reveal className="case card">
            <div className="src-h">
              <Rich html={`<sup>1</sup> ${src["1"]}`} />
            </div>
            <div className="trio">
              {stats.map(([n, unit, body]) => (
                <div className="stat" key={body}>
                  <div className="n">
                    <Rich html={n} />
                    {unit ? (
                      <small>
                        <Rich html={unit} />
                      </small>
                    ) : null}
                  </div>
                  <p>{body}</p>
                </div>
              ))}
            </div>
            <div className="after">
              <span className="n">
                <Rich html={after[0]} />
              </span>
              <span>{after[1]}</span>
            </div>
          </Reveal>
          <Reveal className="stat hot card-dark" delay={120}>
            <div className="src-h">
              <Rich html={`<sup>2</sup> ${src["2"]}`} />
            </div>
            <div className="n">
              <Rich html={hot[0]} />
            </div>
            <div className="n2">
              <Rich html={hot[1]} />
            </div>
            <p>
              <Rich html={hot[2]} />
            </p>
          </Reveal>
        </div>
        <div className="notes">
          {notes.map((note) => (
            <p key={note}>
              <Rich html={note} />
            </p>
          ))}
        </div>
      </div>
    </section>
  );
}
