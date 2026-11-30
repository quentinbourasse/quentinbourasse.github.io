export const AIM_OPTIONS = { 20: "20, tous anneaux", double: "Double, sans numéro" };
for (let number = 1; number <= 20; number += 1) AIM_OPTIONS["D" + number] = "Double " + number;
AIM_OPTIONS.D25 = "Bull 50";

export function validAim(aim) {
  return typeof aim === "string" && Object.hasOwn(AIM_OPTIONS, aim);
}

export function impactKey(segment, multiplier) {
  return segment === 0 ? "M" : ["S", "D", "T"][multiplier - 1] + segment;
}

const numberedZones = Array.from({ length: 20 }, (_, index) => ["S", "D", "T"].map((ring) => ring + (index + 1))).flat();
const zones = new Set([...numberedZones, "S25", "D25", "M"]);

export function addCounts(total, counts) {
  for (const [zone, count] of Object.entries(counts)) total[zone] = (total[zone] ?? 0) + count;
}

export function countDarts(counts) {
  return Object.values(counts).reduce((total, count) => total + count, 0);
}

export function impactLabel(zone) {
  if (zone === "M") return "Manqué";
  if (zone === "S25" || zone === "D25") return zone === "S25" ? "Bull 25" : "Bull 50";
  return { S: "Simple", D: "Double", T: "Triple" }[zone[0]] + " " + zone.slice(1);
}

export function collectImpacts(playerCount, journal) {
  const players = Array.from({ length: playerCount }, () => ({ zones: {} }));
  for (const { playerIndex, darts, aims } of journal) {
    const player = players[playerIndex];
    for (const [index, dart] of darts.entries()) {
      const zone = impactKey(...dart);
      player.zones[zone] = (player.zones[zone] ?? 0) + 1;
      const aim = aims?.[index];
      if (aim) {
        player.aims ??= {};
        const aimed = player.aims[aim] ??= {};
        aimed[zone] = (aimed[zone] ?? 0) + 1;
      }
    }
  }
  return players;
}

function validMap(map) {
  return map && typeof map === "object" && !Array.isArray(map);
}

function validCounts(counts) {
  return validMap(counts) && Object.entries(counts).every(([key, count]) =>
    zones.has(key) && Number.isSafeInteger(count) && count > 0);
}

export function validImpacts(impacts, players) {
  return Array.isArray(impacts) && impacts.length === players.length && impacts.every((entry, index) => {
    if (!entry || !validCounts(entry.zones) || countDarts(entry.zones) !== players[index].darts) return false;
    if (entry.aims === undefined) return true;
    if (!validMap(entry.aims)) return false;
    const aimed = {};
    for (const [aim, counts] of Object.entries(entry.aims)) {
      if (!validAim(aim) || !validCounts(counts)) return false;
      addCounts(aimed, counts);
    }
    return Object.entries(aimed).every(([zone, count]) => count <= (entry.zones[zone] ?? 0));
  });
}
