# Botanical and courtyard assets

The plant meshes, leaf/vein/bark maps, terrain maps, paving and facade geometry in
`botany.js` and `landscape-surfaces.js` are original procedural artwork authored
for LASERPEN. No external plant models, photographs, commercial game assets,
texture downloads or third-party asset packages are incorporated.

Existing Three.js components and geometry utilities retain their upstream MIT
licence. This change does not replace or remove their licence notices.

Trees use tapered hierarchical branches and individually instanced closed curved
leaf meshes, not intersecting billboard cards. Per-tree seeds change branching,
lean and crown dimensions. Outdoor leaves have a separate size preset from indoor foliage (roughly
0.13–0.16 metres long in the current courtyard presets), rather than magnifying
the indoor foliage. Indoor pots retain the existing placement contract.

LOD changes both leaf tessellation and instance density with hysteresis. Mobile
uses lower-detail foliage earlier. The far LOD is an approximation of the same
crown, not a claim of botanical scan accuracy. Real iPhone performance must be
verified separately; no photogrammetry or offline path-traced quality is claimed.

Sunlight is one real directional shadow map fitted to office/tree casters and
nearby ground receivers. Its refresh is scheduled in the existing render loop;
no projected decal or fixed shadow image substitutes for geometry shadows.
