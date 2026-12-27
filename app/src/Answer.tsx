import { clock, seconds, type Match, type Reading, type Song } from './types.ts'

/** The votes for every starting position near the winner. */
function Votes({ shifts }: { shifts: Match['shifts'] }) {
  const most = Math.max(...shifts.filter((_, i) => i % 2), 1)
  const bars = []
  for (let i = 0; i < shifts.length; i += 2) {
    const h = (shifts[i + 1] / most) * 88
    bars.push(<rect key={i} x={(shifts[i] + 60) * 4 + 0.5} y={92 - h} width={3} height={Math.max(h, 0.6)} className={Math.abs(shifts[i]) <= 1 ? 'win' : ''} />)
  }
  return (
    <svg className="votes" viewBox="0 0 484 112" role="img" aria-label="Votes by starting position. One position stands out.">
      {bars}
      <text x="0" y="108">{seconds(60).toFixed(1)} s earlier</text>
      <text x="242" y="108" textAnchor="middle">this position</text>
      <text x="484" y="108" textAnchor="end">{seconds(60).toFixed(1)} s later</text>
    </svg>
  )
}

export function Answer({ song, match, reading }: { song: Song; match: Match; reading: Reading }) {
  const at = seconds(match.start) + seconds(reading.heard.at(-2) ?? 0)
  const others = match.repeats.map(f => clock(seconds(f) + at - seconds(match.start)))
  const again = others.length > 2 ? 'several other places' : others.join(' and ')
  const heard = reading.heard.length / 2
  const shared = match.shared.length / 2
  return (
    <>
      <h1 className="title">{song.title}</h1>
      {song.artist && <p className="artist">{song.artist}</p>}
      <p className="place">
        You are {clock(at)} into it{song.seconds ? `, of ${clock(song.seconds)}` : ''}.
        {others.length > 0 && ` This part repeats, so it could also be ${others.length > 2 ? 'in' : 'at'} ${again}.`}
        {match.speed !== 1 && ` It plays ${Math.abs((match.speed - 1) * 100).toFixed(1)}% too ${match.speed > 1 ? 'fast' : 'slow'}.`}
      </p>
      {song.source && (
        <p className="links">
          <a href={song.source} target="_blank" rel="noreferrer">Whole song on the Internet Archive</a>
          <a href={song.licence} target="_blank" rel="noreferrer">Free to reuse, CC0</a>
        </p>
      )}
      <details className="evidence">
        <summary>Show the evidence</summary>
        <p>
          The marks above are the {heard} strongest points in what was heard. {shared} of them, in ember, sit where this
          recording has one too. Rings are the points of the recording itself.
        </p>
        <p>Pairs of points vote for where in the song this could be. The votes agree on one place:</p>
        <Votes shifts={match.shifts} />
        <dl>
          <div><dt>Above chance</dt><dd>{match.score.toFixed(1)} deviations</dd></div>
          <div><dt>Next best song</dt><dd>{match.second.toFixed(1)} deviations</dd></div>
          <div><dt>Votes</dt><dd>{match.votes}</dd></div>
        </dl>
      </details>
    </>
  )
}
