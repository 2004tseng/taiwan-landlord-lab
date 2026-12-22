/// <reference types="vite/client" />

declare module 'shpjs' {
  function shp(buffer: ArrayBuffer | string): Promise<unknown>;
  export default shp;
}
