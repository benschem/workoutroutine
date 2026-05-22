<script lang="ts">
  import type { BodyRegion } from '@/data/session';

  type Props = {
    regions: BodyRegion[];
  };

  let { regions }: Props = $props();

  const set = $derived(new Set<BodyRegion>(regions));
  const on = (r: BodyRegion) => (set.has(r) ? 'region region--on' : 'region');
</script>

<figure class="body-diagram" aria-label="Worked body regions">
  <div class="body-figs">
    <!-- ============ FRONT VIEW ============ -->
    <svg
      viewBox="0 0 100 240"
      class="body-svg"
      role="img"
      aria-label="front view"
    >
      <ellipse cx="50" cy="14" rx="10" ry="12" class="inert"></ellipse>
      <rect x="46" y="25" width="8" height="6" class="inert"></rect>

      <path
        d="M 22 33 Q 28 30 36 32 L 38 46 Q 30 46 24 49 Z"
        class={on('shoulders')}
      ></path>
      <path
        d="M 78 33 Q 72 30 64 32 L 62 46 Q 70 46 76 49 Z"
        class={on('shoulders')}
      ></path>

      <path
        d="M 38 36 Q 50 34 50 34 L 50 60 Q 44 62 38 60 Z"
        class={on('chest')}
      ></path>
      <path
        d="M 62 36 Q 50 34 50 34 L 50 60 Q 56 62 62 60 Z"
        class={on('chest')}
      ></path>

      <path d="M 22 50 L 28 52 L 30 76 L 22 78 Z" class={on('biceps')}></path>
      <path d="M 78 50 L 72 52 L 70 76 L 78 78 Z" class={on('biceps')}></path>

      <path
        d="M 22 80 L 30 78 L 30 108 L 22 110 Z"
        class={on('forearms')}
      ></path>
      <path
        d="M 78 80 L 70 78 L 70 108 L 78 110 Z"
        class={on('forearms')}
      ></path>

      <path d="M 32 60 L 38 62 L 38 94 L 32 96 Z" class={on('obliques')}></path>
      <path d="M 68 60 L 62 62 L 62 94 L 68 96 Z" class={on('obliques')}></path>

      <path d="M 40 62 L 60 62 L 60 96 L 40 96 Z" class={on('abs')}></path>

      <path
        d="M 32 98 L 48 98 L 46 110 L 34 110 Z"
        class={on('hip-flexors')}
      ></path>
      <path
        d="M 52 98 L 68 98 L 66 110 L 54 110 Z"
        class={on('hip-flexors')}
      ></path>

      <path
        d="M 46 112 L 54 112 L 52 152 L 48 152 Z"
        class={on('adductors')}
      ></path>

      <path
        d="M 30 112 L 46 112 L 46 158 L 32 158 Z"
        class={on('quads')}
      ></path>
      <path
        d="M 70 112 L 54 112 L 54 158 L 68 158 Z"
        class={on('quads')}
      ></path>

      <path d="M 32 162 L 46 162 L 44 224 L 34 224 Z" class="inert"></path>
      <path d="M 68 162 L 54 162 L 56 224 L 66 224 Z" class="inert"></path>
    </svg>

    <!-- ============ BACK VIEW ============ -->
    <svg
      viewBox="0 0 100 240"
      class="body-svg"
      role="img"
      aria-label="back view"
    >
      <ellipse cx="50" cy="14" rx="10" ry="12" class="inert"></ellipse>
      <rect x="46" y="25" width="8" height="6" class="inert"></rect>

      <path
        d="M 22 33 Q 28 30 36 32 L 38 46 Q 30 46 24 49 Z"
        class={on('shoulders')}
      ></path>
      <path
        d="M 78 33 Q 72 30 64 32 L 62 46 Q 70 46 76 49 Z"
        class={on('shoulders')}
      ></path>

      <path
        d="M 38 33 Q 50 30 62 33 L 62 52 L 38 52 Z"
        class={on('upper-back')}
      ></path>

      <path d="M 22 50 L 28 52 L 30 76 L 22 78 Z" class={on('triceps')}></path>
      <path d="M 78 50 L 72 52 L 70 76 L 78 78 Z" class={on('triceps')}></path>

      <path
        d="M 22 80 L 30 78 L 30 108 L 22 110 Z"
        class={on('forearms')}
      ></path>
      <path
        d="M 78 80 L 70 78 L 70 108 L 78 110 Z"
        class={on('forearms')}
      ></path>

      <path d="M 32 52 L 42 54 L 40 84 L 32 82 Z" class={on('lats')}></path>
      <path d="M 68 52 L 58 54 L 60 84 L 68 82 Z" class={on('lats')}></path>

      <path d="M 42 54 L 58 54 L 58 84 L 42 84 Z" class="inert"></path>

      <path
        d="M 36 86 L 64 86 L 62 106 L 38 106 Z"
        class={on('lower-back')}
      ></path>

      <path
        d="M 32 108 L 68 108 L 66 132 L 34 132 Z"
        class={on('glutes')}
      ></path>

      <path
        d="M 30 134 L 48 134 L 46 174 L 32 174 Z"
        class={on('hamstrings')}
      ></path>
      <path
        d="M 70 134 L 52 134 L 54 174 L 68 174 Z"
        class={on('hamstrings')}
      ></path>

      <path
        d="M 32 178 L 46 178 L 44 224 L 34 224 Z"
        class={on('calves')}
      ></path>
      <path
        d="M 68 178 L 54 178 L 56 224 L 66 224 Z"
        class={on('calves')}
      ></path>
    </svg>
  </div>

  {#if regions.length > 0}
    <figcaption class="body-caption">
      {#each regions as r}
        <span class="region-chip">{r.replace(/-/g, ' ')}</span>
      {/each}
    </figcaption>
  {/if}
</figure>

<style>
  .body-diagram {
    margin: 0;
    padding: var(--space-3);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  .body-figs {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-3);
    align-items: end;
  }
  .body-svg {
    width: 100%;
    height: auto;
    max-height: 280px;
  }
  .body-svg :global(.region) {
    fill: var(--surface-2);
    stroke: var(--border);
    stroke-width: 0.4;
    transition: fill 200ms ease;
  }
  .body-svg :global(.region--on) {
    fill: var(--accent-work);
    stroke: var(--accent-work);
  }
  .body-svg :global(.inert) {
    fill: var(--surface-2);
    stroke: var(--border);
    stroke-width: 0.4;
    opacity: 0.55;
  }
  .body-caption {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1);
    margin: 0;
  }
  .region-chip {
    font-family: var(--font-mono);
    font-size: 0.62rem;
    letter-spacing: 0.16em;
    text-transform: uppercase;
    color: var(--accent-work);
    padding: 3px 7px;
    border: 1px solid var(--accent-work);
    border-radius: var(--radius-chip);
    white-space: nowrap;
    opacity: 0.95;
  }
</style>
