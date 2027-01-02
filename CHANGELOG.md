# Changelog

## Unreleased

Added

- The warning for a missing section suggests the `#` when you forgot it.
- A warning when a number in `at` is outside 0 to 1, for example `50` meant as 50%.
- A warning when a key points at a `position: sticky` or `fixed` element, which has no steady place on the page.
- `<ReelGroup>` accepts a `ref` to its group.
- `roll` on shots: tilt the picture, in degrees.
- `curve` accepts your own easing function.
- `enabled={false}` on `<ReelCamera>` hands the camera over, for example to `OrbitControls`.
- `onShot` on `<ReelCamera>` and `reel.camera`: called when another shot becomes the nearest one.
- `scrollTo(at)` on `useReel()` and in `camreel/three`: scroll the page to a shot, for example from a click on the model.
- Debug panel: **Reset** puts back the shots from your code.
- Debug panel: **Hide** folds it into a corner, so it stops covering a phone screen.
- Debug panel: **Right** and **Up** sliders set the `shift` of a shot.

Fixed

- A section hidden with `display: none`, for example on phones, is skipped. Its shot used to land at the top of the page.
- Ids that aren't valid CSS, such as `#3d` or the ones React's `useId` makes, work in `at`. They used to throw.
- Animating between values of different shapes, such as `[1, 2, 3]` and `[1, 2]`, gives a clear error. It used to pass `NaN` along.

## 0.3.0

Added

- The debug panel is now an editor: keep a moved shot and scroll through the result, change the lens, and copy every shot at once.
- `camreel/three`: everything for plain Three.js, without React. React and React Three Fiber are now optional peer dependencies.
- `camreel/three/debug`: the debug panel for plain Three.js.
- `at.target` accepts an element as well as a selector or ref.

Fixed

- Sections that slide or scale into place are measured where they end up, not where they start.
- With a smooth-scroll library such as Lenis, the scene no longer trails the page by a frame.
- `const { measure } = useReel()` works; calling it that way used to throw.

## 0.2.0

Added

- `<ReelDebug />` from `camreel/debug`: lists shots, lets you drag the camera, and copies the result as a shot.
- `portrait`: different settings for tall screens, on shots and poses.
- `useReelValue`: animate lights, materials, colours, animation clips or anything else.
- `useReel().measure()`: measure sections again after a change camreel can't see.
- `hold`: stay at a shot or pose while the page scrolls.
- `shift`: slide the picture across the screen to make room for text.
- `path="orbit"` on `<ReelCamera>`: travel around the look-at point instead of in a straight line.
- `container` on `<Reel>`: follow a scrolling element instead of the page.

Fixed

- Shots no longer move when a phone's address bar hides or shows.
- Shots stay with their sections when content loads inside a `<body>` with a fixed height.

## 0.1.0

First release.
