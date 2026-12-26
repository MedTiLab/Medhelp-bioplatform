// Only the standalone Pages build defines this flag, in both the frame and its tools.
declare const __BP_PAGES__: boolean;
export const onlineDemo = typeof __BP_PAGES__ !== 'undefined' && __BP_PAGES__;
