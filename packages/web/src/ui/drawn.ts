import type { ComponentType } from "react";

export interface DrawnPicture {
  id: string;
  alt: string;
  width: number | null;
}

let picture: ComponentType<DrawnPicture> | null = null;

export const registerPicture = (one: ComponentType<DrawnPicture>): void => void (picture = one);

export const drawnPicture = (): ComponentType<DrawnPicture> | null => picture;
