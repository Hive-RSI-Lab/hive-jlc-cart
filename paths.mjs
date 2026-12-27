// paths.mjs - where this module's files live and which command runs the hive. A hive keeps its config in ~/.config/hive and its state
// in ~/.hive; an older one has ~/.config/h2 and ~/.h2 only, and those are used then. HIVE_CMD (or H2_CMD) names the command.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const home = os.homedir(), has = (p) => fs.existsSync(path.join(home, p));
const pick = (neu, old) => path.join(home, has(neu) || !has(old) ? neu : old);
export const CONF = pick('.config/hive', '.config/h2');   // secrets/, jlc-profile
export const STATE = pick('.hive', '.h2');
export const CMD = process.env.HIVE_CMD || process.env.H2_CMD || (has('core/h2') && !has('core/hive') ? 'h2' : 'hive');
// What the shop's Chrome would otherwise keep outside its profile: pages in ~/.cache, and a picture of its memory after a crash beside the
// machine's own Chrome. Both go inside the profile, so deleting the profile is a whole sign-out.
export const INDOORS = {args: (profile) => [`--disk-cache-dir=${path.join(profile, 'disk-cache')}`], env: (profile) => ({BREAKPAD_DUMP_LOCATION: path.join(profile, 'crashes')})};
