import type {ExactRect, CaptureRect} from 'jpegxl/capture-complete';

type Rect = {left: number; top: number; right: number; bottom: number};
export type Measurement = {
  readonly box: {left: number; top: number; width: number; height: number};
  readonly text: ReadonlyArray<{r: Rect; grow: number; solidText: boolean; certified?: true}>;
  readonly photos: ReadonlyArray<Rect>;
  readonly textComplete?: true;
  readonly edges?: ReadonlyArray<Rect & {soft?: boolean}>;
};
export function measure(element: Element, options?: {edges?: boolean; keep?: {has(node: Node): boolean}}): Measurement;
export function pageRects(page: Element | Measurement, canvas: {width: number; height: number},
  options?: {area?: {x?: number; y?: number; width?: number; height?: number}; edges?: boolean}): {
    exactRects: ExactRect[]; photoRects: CaptureRect[];
    readonly textComplete?: true;
  };
