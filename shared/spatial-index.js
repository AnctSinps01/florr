// Broad-phase circle candidates only; callers keep their exact circle tests.
export class SpatialIndex {
  constructor(cellSize = 160) {
    if (!Number.isFinite(cellSize) || cellSize <= 0)
      throw new RangeError("Spatial cell size must be positive and finite");
    this.cellSize = cellSize;
    this.clear();
  }
  clear() {
    this.cells = new Map();
    this.entries = new Map();
    this.sequence = 0;
    return this;
  }
  bounds(minX, minY, maxX, maxY) {
    if (![minX, minY, maxX, maxY].every(Number.isFinite) || minX > maxX || minY > maxY)
      throw new RangeError("Spatial bounds must be finite and ordered");
    return {
      x0: Math.floor(minX / this.cellSize), x1: Math.floor(maxX / this.cellSize),
      y0: Math.floor(minY / this.cellSize), y1: Math.floor(maxY / this.cellSize),
    };
  }
  insert(circle, value = circle) {
    const { x, y } = circle, radius = circle.radius ?? 0;
    if (!Number.isFinite(radius) || radius < 0)
      throw new RangeError("Spatial radius must be finite and nonnegative");
    const range = this.bounds(x - radius, y - radius, x + radius, y + radius);
    const previousOrder = this.entries.get(value)?.order;
    this.remove(value);
    const entry = { value, order: previousOrder ?? this.sequence++, keys: [] };
    for (let cx = range.x0; cx <= range.x1; cx++) for (let cy = range.y0; cy <= range.y1; cy++) {
      const key = `${cx},${cy}`;
      if (!this.cells.has(key)) this.cells.set(key, new Set());
      this.cells.get(key).add(entry);
      entry.keys.push(key);
    }
    this.entries.set(value, entry);
    return this;
  }
  remove(value) {
    const entry = this.entries.get(value);
    if (!entry) return false;
    for (const key of entry.keys) {
      const cell = this.cells.get(key);
      cell.delete(entry);
      if (!cell.size) this.cells.delete(key);
    }
    this.entries.delete(value);
    return true;
  }
  update(circle, value = circle) {
    return this.insert(circle, value);
  }
  rebuild(values, circleOf = value => value) {
    this.clear();
    for (const value of values) this.insert(circleOf(value), value);
    return this;
  }
  queryBounds(minX, minY, maxX, maxY) {
    const range = this.bounds(minX, minY, maxX, maxY), found = new Set();
    for (let cx = range.x0; cx <= range.x1; cx++) for (let cy = range.y0; cy <= range.y1; cy++)
      for (const entry of this.cells.get(`${cx},${cy}`) || []) found.add(entry);
    // Cell traversal order must not pick a different equal-distance target.
    return [...found].sort((a, b) => a.order - b.order).map(entry => entry.value);
  }
  queryCircle(x, y, radius) {
    if (!Number.isFinite(radius) || radius < 0)
      throw new RangeError("Spatial query radius must be finite and nonnegative");
    return this.queryBounds(x - radius, y - radius, x + radius, y + radius);
  }
}
