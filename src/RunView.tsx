import { useState } from 'react';
import Markdown from 'react-markdown';
import gfm from 'remark-gfm';
import { NAME, challengesTo, stagesOf, turnOf, type Live, type Member, type Run, type Stage } from './council';

const Prose = ({ text }: { text: string }) => <div className="prose"><Markdown remarkPlugins={[gfm]}>{text}</Markdown></div>;
const Who = ({ m }: { m: Member }) => <b className={`who ${m}`}>{NAME[m]}</b>;
const LABEL: Record<Stage, string> = { plan: 'Assignment', answer: 'Answers', challenge: 'Challenges', reply: 'Replies', verdict: 'Decision' };
const POSITION = { held: 'stands by it', revised: 'corrects it', withdrawn: 'withdraws it' };
const SURE = { high: 'High confidence', medium: 'Moderate confidence', low: 'Low confidence' };

export function RunView({ run, live, running, note, canContinue, onContinue }: {
  run: Run; live: Live | null; running: boolean; note?: string; canContinue: boolean; onContinue: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const team = run.mode === 'teamwork';
  const v = run.verdict;
  const stages = stagesOf(run);
  const at = v ? stages.length : live ? stages.indexOf(live.stage) : -1;
  const authors = team ? (run.plan ? [run.plan.lead] : []) : run.members;
  const waiting = (m: Member, s: Stage) => running && live?.stage === s && live.busy.includes(m);
  const debated = authors.filter((m) => challengesTo(run, m).length);
  const copy = () => navigator.clipboard.writeText(v!.final_answer).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1800); });

  const debate = (
    <>
      {run.plan && (
        <div className="plan">
          <p><Who m={run.plan.coordinator} /> {run.plan.instead_of ? <>took this on because <Who m={run.plan.instead_of} /> could not.</> : run.plan.lead === run.plan.coordinator ? 'took this on itself.' : <>wrote the prompt for <Who m={run.plan.lead} />.</>} {run.plan.reason}</p>
          <details><summary>Read the prompt</summary><Prose text={run.plan.brief} /></details>
        </div>
      )}
      <div className={`answers n${authors.length}`}>
        {authors.map((m) => {
          const t = turnOf(run, m, 'answer');
          return (
            <article key={m} className={`answer ${m}`}>
              <header><Who m={m} />{t && <small>{t.model}</small>}</header>
              {t ? <Prose text={t.content.text!} /> : <p className="quiet">{waiting(m, 'answer') ? <span className="pulse">Writing its answer</span> : live?.failed[m] ?? 'No answer.'}</p>}
            </article>
          );
        })}
      </div>
      {(debated.length > 0 || (running && live?.stage === 'challenge')) && (
        <div className="floor">
          <h3>{team ? 'The review' : 'The cross-examination'}</h3>
          {!debated.length && <p className="quiet"><span className="pulse">Reading each other's {team ? 'work' : 'answers'}</span></p>}
          {debated.map((m) => {
            const r = turnOf(run, m, 'reply');
            return (
              <section key={m} className="exchange">
                {challengesTo(run, m).map((c) => (
                  <div key={c.from} className={`line ${c.from}`}><p className="to"><Who m={c.from} /> to {NAME[m]}</p><Prose text={c.text} /></div>
                ))}
                {r ? (
                  <div className={`line back ${m}`}>
                    <p className="to"><Who m={m} /> {r.content.position ? POSITION[r.content.position] : 'replies'}</p>
                    <Prose text={r.content.text!} />
                    {r.content.revised_work && <details><summary>Read the corrected work</summary><Prose text={r.content.revised_work} /></details>}
                  </div>
                ) : waiting(m, 'reply') && <div className={`line back ${m}`}><p className="to"><Who m={m} /> <span className="pulse">is replying</span></p></div>}
              </section>
            );
          })}
        </div>
      )}
    </>
  );

  return (
    <article className="run">
      <h2 className="question">{run.question}</h2>
      {!v && running && (
        <ol className="stages" aria-label="Progress">
          {stages.map((s, i) => <li key={s} className={i < at ? 'done' : i === at ? 'now' : ''} aria-current={i === at ? 'step' : undefined}>{LABEL[s]}</li>)}
        </ol>
      )}
      {!v && running && <p className="deciding pulse" role="status">{live?.stage === 'verdict' ? `${NAME[run.judge]} is writing the answer` : team ? live?.stage === 'plan' ? `${NAME[live.busy[0] ?? run.members[0]]} is writing the prompt` : live?.stage === 'answer' && run.plan ? `${NAME[run.plan.lead]} is doing the work` : 'The others are checking it' : 'The council is debating'}</p>}
      {v && (
        <section className="verdict" id={`verdict-${run.id}`}>
          <Prose text={v.final_answer} />
          <footer>{v.confidence && <span className={`sure ${v.confidence}`}>{SURE[v.confidence]}</span>}<button className="text" onClick={copy}>{copied ? 'Copied' : 'Copy'}</button></footer>
        </section>
      )}
      {note && <p className="note" role="status">{note}</p>}
      {!running && v && run.plan?.instead_of === 'claude' && (
        <p className="handoff"><a href={`https://claude.ai/new?q=${encodeURIComponent(run.plan.brief.slice(0, 6000))}`} target="_blank" rel="noreferrer">Open this prompt in your own Claude account</a> to see its answer for free.</p>
      )}
      {!running && !v && <p className="resume">This {team ? 'task' : 'debate'} is not finished. <button className="soft" disabled={!canContinue} onClick={onContinue}>Continue</button></p>}

      {(run.plan || run.ac_turns.length > 0) && (
        <details className="record">
          <summary>See the debate</summary>
          {v && (
            <div className="grounds">
              {v.confidence_reason && <div className="wide"><h4>{v.confidence ? SURE[v.confidence] : 'Confidence'}</h4><p>{v.confidence_reason}</p></div>}
              {v.strongest_arguments.length > 0 && <div className="wide"><h4>Strongest arguments</h4><ul>{v.strongest_arguments.map((a, i) => <li key={i}>{a.by && <><Who m={a.by} />: </>}{a.text}</li>)}</ul></div>}
              {v.agreements.length > 0 && <div><h4>Where they agree</h4><ul>{v.agreements.map((a, i) => <li key={i}>{a}</li>)}</ul></div>}
              {v.disagreements.length > 0 && <div><h4>Where they disagree</h4><ul>{v.disagreements.map((a, i) => <li key={i}>{a}</li>)}</ul></div>}
              {v.errors.length > 0 && <div className="wide"><h4>Errors and weaknesses found</h4><ul>{v.errors.map((a, i) => <li key={i}>{a.by && <><Who m={a.by} />: </>}{a.text}</li>)}</ul></div>}
              {v.evaluation && <div className="wide"><h4>Independent evaluation</h4><p>{v.evaluation}</p></div>}
              <p className="wide quiet">Answer written by {NAME[run.judge]} ({v.model}){run.members.includes(run.judge) ? ', which also took part in the debate.' : ', which did not take part in the debate.'}</p>
            </div>
          )}
          {debate}
        </details>
      )}
    </article>
  );
}
