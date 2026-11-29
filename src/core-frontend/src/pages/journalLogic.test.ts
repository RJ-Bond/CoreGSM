import { describe, expect, it } from 'vitest';
import { isProblem, steamBenign, steamHint, type Entry } from './journalLogic';

const note = (text: string): Entry => ({ id: 'p1', ts: 0, kind: 'plugin', serverId: 1, serverName: 'S', text, status: 'steam', error: '', by: '' });

describe('the lines of Steam in the journal', () => {
  it('reads the answers of Steam', () => {
    expect(steamHint('STEAM: соединение 7656… — OnValidateAuthTicketResponse for SteamID: 7656…, Response: k_EAuthSessionResponseAuthTicketCanceled')).toBe('cancelled');
    expect(steamHint('STEAM: соединение 3323939976 — AuthSessionCancelled')).toBe('cancelled');
    expect(steamHint('Response: k_EAuthSessionResponseUserNotConnectedToSteam')).toBe('noSteam');
    expect(steamHint('Response: k_EAuthSessionResponseAuthTicketInvalidAlreadyUsed')).toBe('reused');
    expect(steamHint('something else')).toBeNull();
  });
  it('a session closed by the player is not a problem, a rejected ticket is', () => {
    expect(steamBenign('Response: k_EAuthSessionResponseAuthTicketCanceled')).toBe(true);
    expect(isProblem(note('Response: k_EAuthSessionResponseAuthTicketCanceled'))).toBe(false);
    expect(isProblem(note('Response: k_EAuthSessionResponseAuthTicketInvalid'))).toBe(true);
  });
});
