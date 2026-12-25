# My Bench progress

This branch is my Bench home folder, so I can carry on from any computer. It holds:

- `lessons/`: the part code I wrote in each lesson, and each lesson's programs.
- `projects/`: my own builds, one folder each.
- `bench-backup-*.json`: a backup saved from Bench. It also has what Bench keeps in the browser rather than in files: which lesson steps are ticked, and each lesson's board.

## Carry on from another computer

1. Get Bench and run it (the newest work is on `circuit-boards`):

   ```sh
   git clone https://github.com/Ranaco/bench
   cd bench
   git checkout circuit-boards
   pnpm install
   pnpm dev
   ```

2. Get this branch as its own folder, outside Bench's folder:

   ```sh
   git clone -b my-progress --single-branch https://github.com/Ranaco/bench bench-home
   ```

3. In Bench, open Settings, type the `bench-home` folder's full path under "Your home folder", and press Use it. Bench adds its `tsconfig.json`, `types.ts` and `thermal.ts` there; `.gitignore` keeps them out of this branch, since they hold that computer's paths.

4. Still in Settings, under "Your work", press "Restore a backup…" and choose the newest `bench-backup-*.json` here. That brings back the ticks and the lesson boards.

## Saving again

Commit and push from `bench-home` as usual. To carry the ticks and lesson boards too, press Save a backup in Settings first and put the file in this folder.
