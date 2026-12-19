import { Object3D } from "three";
export function studio(canvas: HTMLCanvasElement): {
  show(obj: Object3D): void;
  water(ship: { id: number; L: number; B: number }, active: boolean): void;
  draw(
    width: number,
    height: number,
    angle: number,
    pitch: number,
    zoom: number,
  ): void;
  dispose(): void;
};
