interface NetworkInformation {
  saveData?: boolean;
  effectiveType?: string;
}

/**
 * Data saver or a 2G connection. Downloads that only prepare a feature wait
 * until the visitor moves to that feature.
 */
export function prefersLessData(): boolean {
  if (typeof navigator === "undefined") return false;
  const connection = (
    navigator as Navigator & { connection?: NetworkInformation }
  ).connection;
  return (
    connection?.saveData === true ||
    connection?.effectiveType === "2g" ||
    connection?.effectiveType === "slow-2g"
  );
}
