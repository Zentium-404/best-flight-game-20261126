// Mission definitions and outcome text: what each sortie asks for, when it is won, and the
// line the debrief shows. Kept apart from the world (rules) and main (screens) so new missions
// are one entry in config plus a rule here.
import { MISSIONS, PLANE, WORLD } from './config.js';

/** The mission object for an id, or the first one when unknown. */
export function getMission(id) {
  return MISSIONS.find((mission) => mission.id === id) ?? MISSIONS[0];
}

/**
 * How the sortie ended, as {won, title, detail} — called once, when the world stops.
 * The world already set state.outcome for crashes; success text is built here from the mission.
 */
export function outcome(world) {
  const plane = world.plane;
  const mission = getMission(world.state.mission);
  if (!plane.alive) {
    return { won: false, title: 'SORTIE FAILED', detail: world.state.outcome || 'The aircraft is down.' };
  }
  if (!plane.landed) {
    return { won: false, title: 'OUT OF FUEL', detail: 'The engine went quiet and the glide ended short.' };
  }
  switch (mission.id) {
    case 'rings':
      return {
        won: world.state.ringsPassed === world.rings.length,
        title: world.state.ringsPassed === world.rings.length ? 'ALL RINGS CLEARED' : 'SORTIE ENDED',
        detail: world.state.ringsPassed === world.rings.length
          ? `All ${world.rings.length} rings through. Clean flying.`
          : `${world.state.ringsPassed} of ${world.rings.length} rings cleared.`,
      };
    case 'land': {
      const onStrip = world.onRunway(plane.x, plane.z);
      return {
        won: onStrip,
        title: onStrip ? 'TOUCHDOWN' : 'LANDED SHORT',
        detail: onStrip
          ? `Down on the strip at ${Math.round(plane.speed * 1.94384)} knots. Wheels stopped.`
          : 'You put it down — but not on the runway.',
      };
    }
    case 'lowrun':
      return {
        won: true,
        title: 'WAYPOINT REACHED',
        detail: 'Low pass complete. In under the radar and out the other side.',
      };
    case 'canyon': {
      const allRings = world.state.ringsPassed === world.rings.length;
      return {
        won: allRings,
        title: allRings ? 'VALLEY DASH COMPLETE' : 'PART SCORE',
        detail: allRings
          ? 'Rings cleared at deck level. Now bring it home.'
          : `${world.state.ringsPassed} of ${world.rings.length} rings before you set it down.`,
      };
    }
    default:
      return { won: true, title: 'SORTIE COMPLETE', detail: '' };
  }
}

/** Where the next objective sits, for the debrief and the HUD: {x, z, y} or null. */
export function objective(world) {
  if (world.state.mission === 'lowrun') return world.waypoint;
  const nextRing = world.rings.find((ring) => !ring.passed);
  return nextRing ?? null;
}

export { MISSIONS, PLANE, WORLD };
