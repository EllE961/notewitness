export interface Past {
  id: string
  title: string
  artist: string
  when: number
}

const KEY = 'notewitness-history'

export function readHistory(): Past[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]') as Past[]
  } catch {
    return []
  }
}

export function writeHistory(all: Past[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(all.slice(0, 200)))
  } catch {
    // Private windows may refuse storage. The page still works.
  }
}

const day = new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'long' })
const time = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' })

export function History({ past, clear }: { past: Past[]; clear: () => void }) {
  const days = Map.groupBy(past, p => day.format(p.when))
  return (
    <main className="page">
      <h1>History</h1>
      {past.length === 0 ? (
        <p className="lead">Songs you recognise are listed here, on this device only.</p>
      ) : (
        <>
          <p className="lead">Kept on this device only. <button className="text" onClick={clear}>Clear history</button></p>
          {[...days].map(([name, items]) => (
            <section key={name}>
              <h2>{name}</h2>
              <ul className="songs past">
                {items.map(p => (
                  <li key={p.when}>
                    <span className="long">{time.format(p.when)}</span>
                    <span className="name">{p.title}</span>
                    <span className="by">{p.artist}</span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </>
      )}
    </main>
  )
}
