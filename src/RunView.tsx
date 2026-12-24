import { Suspense, lazy, useEffect, useState } from 'react';
import { Table } from './Table';
import { challengesTo, hue, nameOf, stagesOf, turnOf, type Choice, type Live, type Member, type Plan, type Run, type Stage, type Sum } from './council';

/** A finished web page in an answer can be opened and saved. The frame is isolated: the page cannot reach this site or the account. */
const pageIn = (text: string) => text.match(/```html?\s*\n([\s\S]*?<\/html>)\s*```/i)?.[1] ?? text.match(/^\s*(<!doctype html[\s\S]*<\/html>)/i)?.[1] ?? null;
function Page({ html }: { html: string }) {
  const save = () => { const u = URL.createObjectURL(new Blob([html], { type: 'text/html' })); const a = document.createElement('a'); a.href = u; a.download = 'website.html'; a.click(); setTimeout(() => URL.revokeObjectURL(u), 5000); };
  return (
    <div className="site">
      <iframe title="The web page" sandbox="allow-scripts allow-forms" srcDoc={html} />
      <p><span>This is the working page.</span><button className="soft" onClick={save}>Download the page</button></p>
    </div>
  );
}
const Final = ({ text }: { text: string }) => {
  const html = pageIn(text);
  if (!html) return <Prose text={text} />;
  const rest = text.replace(/```html?\s*\n[\s\S]*?<\/html>\s*```/i, '').replace(html, '').trim();
  return <><Page html={html} />{rest && <Prose text={rest} />}<details><summary>See the code</summary><div className="prose"><pre><code>{html}</code></pre></div></details></>;
};
const Rich = lazy(() => import('./Prose'));
const Prose = ({ text }: { text: string }) => <Suspense fallback={<div className="prose plain">{text}</div>}><Rich text={text} /></Suspense>;
/** Seconds since this step began, so a long wait never looks like a stop. */
export function Since() {
  const [n, setN] = useState(0);
  useEffect(() => { const from = Date.now(), t = setInterval(() => setN(Math.floor((Date.now() - from) / 1000)), 1000); return () => clearInterval(t); }, []);
  return n < 3 ? null : <span className="since" aria-hidden="true">{n < 60 ? `${n} s` : `${Math.floor(n / 60)} min ${n % 60} s`}</span>;
}
/** A long question is folded, so the answer is never far away. */
export function Asked({ text }: { text: string }) {
  const long = text.length > 700 || text.split('\n').length > 12;
  const [all, setAll] = useState(false);
  return <div className="asked"><h2 className={long && !all ? 'question fold' : 'question'}>{text}</h2>{long && <button className="text" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Show less' : 'Show all'}</button>}</div>;
}
const Who = ({ m }: { m: Member }) => <b className="who" style={hue(m)}>{nameOf(m)}</b>;
const LABEL: Record<Stage, string> = { plan: 'Assignment', answer: 'Answers', challenge: 'Challenges', reply: 'Replies', verdict: 'Decision', work: 'Work', exchange: 'Exchange', check: 'Check' };
/** What the server calculated again. */
const Sums = ({ sums }: { sums?: Sum[] }) => (sums?.length ? <ul className="sums">{sums.map((x, i) => <li key={i} className={x.ok ? '' : 'wrong'}><span>{x.what}: {x.expr}</span><b>{x.got}</b>{!x.ok && <em>the text said {x.said}</em>}</li>)}</ul> : null);
const POSITION = { held: 'stands by it', revised: 'corrects it', withdrawn: 'withdraws it' };
const SURE = { high: 'High confidence', medium: 'Moderate confidence', low: 'Low confidence' };

type Props = { run: Run; live: Live | null; running: boolean; note?: string; canContinue: boolean; onContinue: () => void };
export const RunView = (p: Props) => (p.run.mode === 'auto' || p.run.mode === 'team' ? <TeamView {...p} /> : <DebateView {...p} />);

/** Several AIs on one shared solution. The answer comes first; how they made it is one click away. */
function TeamView({ run, live, running, note, canContinue, onContinue }: Props) {
  const [copied, setCopied] = useState(false);
  const v = run.verdict, plan = run.plan as Choice | null;
  const team = plan ? plan.chosen : [];
  const work = run.ac_turns.filter((t) => t.phase === 'work'), talk = run.ac_turns.filter((t) => t.phase === 'exchange');
  const solo = !!plan && run.mode === 'auto' && team.length === 1 && !work.length;
  const busy = (m: Member) => running && !!live?.busy.includes(m);
  const state = (m: Member) =>
    busy(m) ? live!.stage === 'exchange' ? 'Checking with the team' : live!.stage === 'verdict' ? 'Putting it together' : turnOf(run, team[0], 'work') ? 'Improving the solution' : 'Writing the first version'
    : live?.failed[m] ? 'Not available' : turnOf(run, m, 'exchange') ? turnOf(run, m, 'exchange')!.content.ready ? 'Happy with the result' : 'Sent corrections' : turnOf(run, m, 'work') ? 'Done' : 'Waiting';
  const doing = !plan ? 'Choosing the right AIs' : solo ? `${nameOf(team[0])} is answering`
    : live?.stage === 'check' ? 'A second AI is checking the result, and the numbers are calculated again'
    : live?.stage === 'verdict' ? 'The coordinator is finishing the answer' : live?.stage === 'exchange' ? 'The team is checking the result together' : live?.busy[0] ? `${nameOf(live.busy[0])} is ${work.length ? 'improving the shared solution' : 'writing the first version'}` : 'The team is working';
  const hands = [...new Set([...work, ...talk].map((t) => t.member))];
  const sums = [...talk.flatMap((t) => t.content.sums ?? []), ...(v?.checked?.sums ?? [])], wrong = sums.filter((x) => !x.ok).length;
  const copy = () => navigator.clipboard.writeText(v!.final_answer).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1800); });
  return (
    <article className="run">
      <Asked text={run.question} />
      {running && <p className="deciding" role="status"><Table seats={team} busy={live?.busy} size={46} /><span className="pulse">{v ? 'You can read the answer now. A second AI is still checking it, and corrections will appear here' : doing}</span><Since key={v ? 'check' : doing} /></p>}
      {!v && !solo && team.length > 0 && (
        <ol className="team" aria-label="The team">
          {team.map((m) => <li key={m} style={hue(m)} className={busy(m) ? 'now' : turnOf(run, m, 'work') || turnOf(run, m, 'exchange') ? 'done' : ''}><Who m={m} /><span>{plan!.roles[m]}</span><small>{state(m)}</small></li>)}
        </ol>
      )}
      {v && (
        <section className="verdict" id={`verdict-${run.id}`}>
          <Final text={v.final_answer} />
          <footer><span>{v.single || hands.length < 2 ? `Answered by ${nameOf(v.single ?? hands[0] ?? run.judge!)}` : `Made together by ${hands.map(nameOf).join(', ').replace(/, ([^,]*)$/, ' and $1')}`}{sums.length > 0 && `. ${sums.length} calculation${sums.length > 1 ? 's' : ''} done again${wrong ? `, ${wrong} sent back for correction` : ', all correct'}`}{v.checked && !v.checked.ok && !v.checked.fixed && '. The last check found points that are not corrected yet: see the teamwork'}</span><button className="text" onClick={copy}>{copied ? 'Copied' : 'Copy'}</button></footer>
        </section>
      )}
      {note && <p className="note" role="status">{note}</p>}
      {!running && !v && <p className="resume">This is not finished. <button className="soft" disabled={!canContinue} onClick={onContinue}>Continue</button></p>}
      {plan && (v || work.length > 0) && (
        <details className="record">
          <summary>{v?.single ? 'Why this AI' : 'See the teamwork'}</summary>
          <p className="why">{plan.reason}{plan.tried.length > 0 && ` ${plan.tried.map(nameOf).join(' and ')} could not answer at that moment, so another AI took over.`}</p>
          {work.map((t, i) => (
            <section key={t.member} className="share" style={hue(t.member)}>
              <p className="to"><Who m={t.member} /> {t.content.role}</p>
              <Prose text={t.content.text || 'No note.'} />
              {t.content.solution ? <details><summary>Read version {work.slice(0, i + 1).filter((x) => x.content.solution).length} of the solution</summary><Final text={t.content.solution} /></details> : <p className="quiet">Left the solution as it was.</p>}
            </section>
          ))}
          {talk.length > 0 && <h3>Then the others checked it</h3>}
          {talk.map((t) => (
            <section key={t.member} className="share" style={hue(t.member)}>
              <p className="to"><Who m={t.member} /> {t.content.ready ? 'is happy with it' : 'asks for corrections'}</p>
              <Prose text={t.content.text || 'Nothing to add.'} />
              <Sums sums={t.content.sums} />
            </section>
          ))}
          {v?.combined && <p className="why"><Who m={run.judge!} /> worked the last corrections into the final answer.</p>}
          {v?.checked && <section className="share" style={hue(v.checked.by)}><h3>The last check</h3><p className="to"><Who m={v.checked.by} /> {v.checked.ok ? 'found nothing to correct' : v.checked.fixed ? 'found problems, which were then corrected' : 'found problems that could not be corrected automatically'}</p>{v.checked.text && <Prose text={v.checked.text} />}<Sums sums={v.checked.sums} /></section>}
          {v?.agreed && !v.checked?.fixed && <p className="why">Everybody agreed on the last version, so it is the final answer.</p>}
        </details>
      )}
    </article>
  );
}

/** Debates, and teamwork from older conversations. */
function DebateView({ run, live, running, note, canContinue, onContinue }: Props) {
  const [copied, setCopied] = useState(false);
  const team = run.mode === 'teamwork';
  const v = run.verdict;
  const stages = stagesOf(run);
  const at = v ? stages.length : live ? stages.indexOf(live.stage) : -1;
  const plan = run.plan as Plan | null, judge = run.judge ?? '';
  const authors = team ? (plan ? [plan.lead] : []) : run.members;
  const waiting = (m: Member, s: Stage) => running && live?.stage === s && live.busy.includes(m);
  const debated = authors.filter((m) => challengesTo(run, m).length);
  const copy = () => navigator.clipboard.writeText(v!.final_answer).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1800); });

  const debate = (
    <>
      {plan && (
        <div className="plan">
          <p><Who m={plan.coordinator} /> {plan.instead_of ? <>took this on because <Who m={plan.instead_of} /> could not.</> : plan.lead === plan.coordinator ? 'took this on itself.' : <>wrote the prompt for <Who m={plan.lead} />.</>} {plan.reason}</p>
          <details><summary>Read the prompt</summary><Prose text={plan.brief} /></details>
        </div>
      )}
      <div className={`answers n${authors.length}`}>
        {authors.map((m) => {
          const t = turnOf(run, m, 'answer');
          return (
            <article key={m} className={`answer ${m}`} style={hue(m)}>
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
                  <div key={c.from} className="line" style={hue(c.from)}><p className="to"><Who m={c.from} /> to {nameOf(m)}</p><Prose text={c.text} /></div>
                ))}
                {r ? (
                  <div className="line back" style={hue(m)}>
                    <p className="to"><Who m={m} /> {r.content.position ? POSITION[r.content.position] : 'replies'}</p>
                    <Prose text={r.content.text!} />
                    {r.content.revised_work && <details><summary>Read the corrected work</summary><Prose text={r.content.revised_work} /></details>}
                  </div>
                ) : waiting(m, 'reply') && <div className="line back" style={hue(m)}><p className="to"><Who m={m} /> <span className="pulse">is replying</span></p></div>}
              </section>
            );
          })}
        </div>
      )}
    </>
  );

  return (
    <article className="run">
      <Asked text={run.question} />
      {!v && running && (
        <ol className="stages" aria-label="Progress">
          {stages.map((s, i) => <li key={s} className={i < at ? 'done' : i === at ? 'now' : ''} aria-current={i === at ? 'step' : undefined}>{LABEL[s]}</li>)}
        </ol>
      )}
      {!v && running && <p className="deciding pulse" role="status">{live?.stage === 'verdict' ? `${nameOf(judge)} is writing the answer` : team ? live?.stage === 'plan' ? `${nameOf(live.busy[0] ?? run.members[0])} is writing the prompt` : live?.stage === 'answer' && plan ? `${nameOf(plan.lead)} is doing the work` : 'The others are checking it' : 'The council is debating'}<Since key={live?.stage} /></p>}
      {v && (
        <section className="verdict" id={`verdict-${run.id}`}>
          <Prose text={v.final_answer} />
          <footer>{v.confidence && <span className={`sure ${v.confidence}`}>{SURE[v.confidence]}</span>}<button className="text" onClick={copy}>{copied ? 'Copied' : 'Copy'}</button></footer>
        </section>
      )}
      {note && <p className="note" role="status">{note}</p>}
      {!running && v && plan?.instead_of === 'claude' && (
        <p className="handoff"><a href={`https://claude.ai/new?q=${encodeURIComponent(plan.brief.slice(0, 6000))}`} target="_blank" rel="noreferrer">Open this prompt in your own Claude account</a> to see its answer for free.</p>
      )}
      {!running && !v && <p className="resume">This {team ? 'task' : 'debate'} is not finished. <button className="soft" disabled={!canContinue} onClick={onContinue}>Continue</button></p>}

      {(plan || run.ac_turns.length > 0) && (
        <details className="record">
          <summary>See the debate</summary>
          {v && (
            <div className="grounds">
              {v.confidence_reason && <div className="wide"><h3>{v.confidence ? SURE[v.confidence] : 'Confidence'}</h3><p>{v.confidence_reason}</p></div>}
              {v.strongest_arguments.length > 0 && <div className="wide"><h3>Strongest arguments</h3><ul>{v.strongest_arguments.map((a, i) => <li key={i}>{a.by && <><Who m={a.by} />: </>}{a.text}</li>)}</ul></div>}
              {v.agreements.length > 0 && <div><h3>Where they agree</h3><ul>{v.agreements.map((a, i) => <li key={i}>{a}</li>)}</ul></div>}
              {v.disagreements.length > 0 && <div><h3>Where they disagree</h3><ul>{v.disagreements.map((a, i) => <li key={i}>{a}</li>)}</ul></div>}
              {v.errors.length > 0 && <div className="wide"><h3>Errors and weaknesses found</h3><ul>{v.errors.map((a, i) => <li key={i}>{a.by && <><Who m={a.by} />: </>}{a.text}</li>)}</ul></div>}
              {v.evaluation && <div className="wide"><h3>Independent evaluation</h3><p>{v.evaluation}</p></div>}
              <p className="wide quiet">Answer written by {nameOf(judge)} ({v.model}){run.members.includes(judge) ? ', which also took part in the debate.' : ', which did not take part in the debate.'}</p>
            </div>
          )}
          {debate}
        </details>
      )}
    </article>
  );
}
