/** Keeps several maps on the same place and zoom. */
export interface SyncedMap {
  on(event: 'move', listener: () => void): unknown;
  off(event: 'move', listener: () => void): unknown;
  getCenter(): { lng: number; lat: number };
  getZoom(): number;
  jumpTo(view: { center: { lng: number; lat: number }; zoom: number }): unknown;
}

export interface ViewSync {
  /** Add a map to the group; call the result to remove it. */
  join(map: SyncedMap): () => void;
}

export function createViewSync(): ViewSync {
  const maps = new Set<SyncedMap>();
  // Moving the others makes them report a move too, which must not travel back.
  let applying = false;
  const copy = (from: SyncedMap, to: SyncedMap) =>
    to.jumpTo({ center: from.getCenter(), zoom: from.getZoom() });

  return {
    join(map) {
      const [first] = maps;
      if (first) copy(first, map);
      maps.add(map);
      const move = () => {
        if (applying) return;
        applying = true;
        for (const other of maps) if (other !== map) copy(map, other);
        applying = false;
      };
      map.on('move', move);
      return () => {
        map.off('move', move);
        maps.delete(map);
      };
    },
  };
}
