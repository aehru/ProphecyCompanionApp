// Taking projections back off a campaign server.
//
// Apart from repositories/campaigns because deleting a CHARACTER needs it too,
// and campaigns already imports characters.

import { and, eq, inArray, isNotNull, or } from 'drizzle-orm';

import { db } from '@/db/client';
import { campaigns, campaignShares, characters, type Campaign } from '@/db/schema';
import { CampaignSocket } from '@/lib/campaign-client';
import { playerHello, unshareMsg } from '@/lib/campaign-protocol';

/**
 * Best-effort purge of one character's projection from the campaign server: a
 * short-lived socket that says hello, unshares, and closes. Resolves once sent
 * (there is no ack for unshare) or after a short timeout when unreachable.
 * Used when the campaign is NOT currently broadcasting (unchecking a character
 * while live rides the live socket instead — use-campaign-live's diff). A v2
 * player hello works for GM-role rows too: unshare is unrestricted for room
 * members, and a charId-less hello has no presence side effect.
 */
export function unshareFromServer(campaign: Campaign, charUuid: string): Promise<void> {
  return unshareManyFromServer(campaign, [charUuid]);
}

/** How long to wait on an unreachable server before giving up the purge. */
const UNSHARE_TIMEOUT_MS = 4000;

/**
 * The same purge for SEVERAL characters, over ONE socket.
 *
 * One connection and N frames, not N connections: the frames are processed in
 * order behind the same `welcome`, so the batch costs exactly what a single
 * unshare costs. Leaving a campaign used to open a socket per character and
 * await each in turn — eight characters against an unreachable relay meant
 * eight four-second timeouts in series before the local row would go.
 */
export function unshareManyFromServer(
  campaign: Campaign,
  charUuids: readonly string[],
): Promise<void> {
  // A table with no relay attached has nothing to purge, and neither has an
  // empty list — don't open a socket to say nothing.
  const { serverUrl, code } = campaign;
  if (!serverUrl || !code || charUuids.length === 0) return Promise.resolve();
  return new Promise((resolve) => {
    let done = false;
    // The timeout is cleared on the happy path: it used to outlive the resolve,
    // holding the socket closure for four more seconds and closing it twice.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finish = (socket: CampaignSocket) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      socket.close();
      resolve();
    };
    const socket: CampaignSocket = new CampaignSocket({
      serverUrl,
      hello: playerHello(code),
      onMessage: (msg) => {
        // welcome = the hello was accepted; the unshares right behind it will be
        // processed in order — safe to close.
        if (msg.type === 'welcome') {
          for (const uuid of charUuids) socket.send(unshareMsg(uuid));
          finish(socket);
        } else if (msg.type === 'error') {
          finish(socket);
        }
      },
    });
    socket.connect();
    // Unreachable server: don't block the leave flow.
    timer = setTimeout(() => finish(socket), UNSHARE_TIMEOUT_MS);
  });
}

/** A server holding projections of some characters. */
export interface PublishedShare {
  campaign: Campaign;
  charUuids: string[];
}

/**
 * Where the given characters may have been published. Read BEFORE deleting them:
 * the uuid is the server's only handle on a projection, and it goes with the row.
 * A GM's PNJ only ever left the device if the table shares them.
 */
export async function publishedShares(characterIds: readonly number[]): Promise<PublishedShare[]> {
  const rows = await db
    .select({ campaign: campaigns, uuid: characters.uuid })
    .from(campaignShares)
    .innerJoin(campaigns, eq(campaigns.id, campaignShares.campaignId))
    .innerJoin(characters, eq(characters.id, campaignShares.characterId))
    .where(
      and(
        inArray(characters.id, [...characterIds]),
        isNotNull(campaigns.serverUrl),
        isNotNull(campaigns.code),
        or(eq(campaigns.role, 'player'), eq(campaigns.shareNpcs, true)),
      ),
    );
  const byCampaign = new Map<number, PublishedShare>();
  for (const { campaign, uuid } of rows) {
    if (uuid == null) continue;
    const share = byCampaign.get(campaign.id) ?? { campaign, charUuids: [] };
    share.charUuids.push(uuid);
    byCampaign.set(campaign.id, share);
  }
  return [...byCampaign.values()];
}
