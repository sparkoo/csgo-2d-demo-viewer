import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "vite";

test("active smokes keep the circle until a usable footprint is available", async (t) => {
  const server = await createServer({ server: { middlewareMode: true, hmr: false } });
  t.after(() => server.close());
  const { default: MapNade } = await server.ssrLoadModule("/src/Player/map/MapNade.jsx");
  const render = (smokeFootprint) => new MapNade({
    nade: { kind: "smoke", action: "explode", x: 25, y: 50, smokeFootprint },
  }).render();

  for (const footprint of [undefined, { path: "", size: 8 }, { path: "M0 0Z", size: 0 }]) {
    const circle = render(footprint);
    assert.equal(circle.props.className, "mapNade smoke explode");
    assert.deepEqual(circle.props.style, { left: "25%", top: "50%" });
  }
  const footprint = { path: "M0 0L1 1Z", size: 8 };
  assert.equal(render(footprint).props.nade.smokeFootprint, footprint);
});
