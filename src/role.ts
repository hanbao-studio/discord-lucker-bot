export interface RoleActions {
  add(userId: string): Promise<unknown>;
  remove(userId: string): Promise<unknown>;
}

const UNKNOWN_MEMBER = 10007; // Discord's code for someone who has left the server

/** Only the latest violator has the role: take it off the previous one, then give it to the new one. */
export async function passRole(role: RoleActions, previousId: string | undefined, nextId: string): Promise<void> {
  if (previousId && previousId !== nextId) {
    await role.remove(previousId).catch((err) => {
      if (err?.code !== UNKNOWN_MEMBER) throw err;
    });
  }
  await role.add(nextId);
}
