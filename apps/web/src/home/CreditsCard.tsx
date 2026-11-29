import { CREDITS } from './credits';

/** Settings: the 3D models Bench reuses from others, with their sources and licences. */
export function CreditsCard() {
  return (
    <section className="settings-card" aria-labelledby="credits-title">
      <h2 id="credits-title">3D model credits</h2>
      <p className="settings-note">
        Bench builds most of its 3D parts itself, from their datasheets. These it reuses, each from the exact file and
        version named, under its own licence. The licence texts are beside the files in Bench’s repo.
      </p>
      <ul className="credits">
        {CREDITS.map((credit) => (
          <li key={credit.id}>
            <p className="credit-name">{credit.name}</p>
            <p className="settings-note">{credit.usedFor}</p>
            <p className="credit-detail">
              {`${credit.library} · ${credit.copyright} · `}
              <a href={credit.licenceUrl} target="_blank" rel="noreferrer">
                {credit.licence}
              </a>
              {' · '}
              <a href={credit.source} target="_blank" rel="noreferrer">
                {`the file, at ${credit.commit.slice(0, 8)}`}
              </a>
            </p>
            <p className="credit-detail">{`Changed: ${credit.changes}`}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
