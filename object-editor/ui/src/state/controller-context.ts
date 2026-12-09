// The window's controller, as far as the editor uses it (the world tabs switch the window's world).
import { createContext, useContext } from 'react';

export interface Controller {
  switchTo(id: string): void;
}

export const ControllerContext = createContext<Controller | null>(null);
export const useControllerRef = (): Controller | null => useContext(ControllerContext);
