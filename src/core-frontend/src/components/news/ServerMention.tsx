import { createContext, useContext, type ReactNode } from 'react';
import type { Server } from '../../api';
import { GameAvatar } from '../../ui';
import { useApiQuery } from '../../ui/query';
import { serverIdOfLink } from './newsArt';

/** on in the text of a news on the panel: a link to a server of the panel becomes a chip with its game and state */
export const ServerChipsCtx = createContext(false);

/**
 * A server named in a news («[RU] Standard PvE» linked by {servers}): a chip with the picture of its game, its name and a dot of its
 * state, a link to its page in the same tab. A link to a server this panel does not have stays a plain link.
 */
export function ServerMention({ href, children, plain }: { href: string; children: ReactNode; plain: ReactNode }) {
  const on = useContext(ServerChipsCtx);
  const id = on ? serverIdOfLink(href) : null;
  // the list of servers is asked only where chips are on (the news text of the panel), not in the Discord preview
  return id == null ? <>{plain}</> : <ServerChip id={id} plain={plain}>{children}</ServerChip>;
}

function ServerChip({ id, children, plain }: { id: number; children: ReactNode; plain: ReactNode }) {
  const q = useApiQuery<Server[]>('/servers');
  const s = q.data?.find((x) => x.id === id);
  if (!s) return <>{plain}</>;
  return (
    <a className="nw-mention" href={`/servers/${s.id}`} title={s.online ? `${s.players}/${s.maxPlayers}` : undefined}>
      <GameAvatar game={s.game} size={16} />
      <span className="nw-mention-name">{children}</span>
      <i className={s.online ? 'is-on' : 'is-off'} aria-hidden />
    </a>
  );
}
