import { Room, type Member, type RoomTimes } from './Room.ts';

/** No vowels, so codes never spell anything, and no letters that are easily mixed up. */
const LETTERS = 'BCDFGHJKLMNPQRSTVWXZ';

export interface Place {
  room: Room;
  member: Member;
}

/** All rooms on this server, and the way into them. */
export class Lobby {
  readonly rooms = new Map<string, Room>();

  /** `hasCapacity` says whether this server can run another match without slowing down the others. */
  constructor(private readonly hasCapacity: () => boolean, private readonly times: RoomTimes) {}

  /** Open a new room, or return null when the server is too busy. */
  create(isPublic: boolean): Room | null {
    if (!this.hasCapacity()) return null;
    let code: string;
    do {
      code = Array.from({ length: 4 }, () => LETTERS[Math.floor(Math.random() * LETTERS.length)]).join('');
    } while (this.rooms.has(code));
    const room = new Room(code, isPublic, this.times);
    this.rooms.set(code, room);
    return room;
  }

  find(code: string) {
    return this.rooms.get(code.toUpperCase());
  }

  /**
   * The best public room for somebody who just wants to play: one where people are queueing, or else
   * the fullest running match with a seat free, so that strangers end up together instead of spread thin.
   */
  findPublic(): Room | null {
    const rank = (room: Room) => room.members.length + (room.isRunning ? 0 : 10);
    let best: Room | null = null;
    for (const room of this.rooms.values()) {
      if (room.isPublic && !room.isFull && (!best || rank(room) > rank(best))) best = room;
    }
    return best;
  }

  /** The seat somebody had before their connection dropped, if it is still being kept for them. */
  findSeat(token: string): Place | null {
    for (const room of this.rooms.values()) {
      const member = room.members.find((m) => m.token === token);
      if (member) return { room, member };
    }
    return null;
  }

  step(now: number) {
    for (const room of this.rooms.values()) {
      room.step(now);
      if (room.members.length > 0) continue;
      room.dispose();
      this.rooms.delete(room.code);
    }
  }

  get players() {
    let count = 0;
    for (const room of this.rooms.values()) count += room.members.filter((m) => m.connection).length;
    return count;
  }
}
