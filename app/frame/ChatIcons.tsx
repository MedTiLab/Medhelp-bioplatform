const paths = {
  check:'m5 12 4 4L19 6', warn:'M12 8v5M12 16.5h.01M10.3 3.9 2 18a2 2 0 0 0 1.7 3h16.6a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z',
  more:'M5 12h.01M12 12h.01M19 12h.01', send:'m21 3-7 18-4-8-8-4 19-6Zm0 0L10 13',
  new:'M11 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-6M18 2l4 4-11 11-5 1 1-5Z',
  history:'M3 11a9 9 0 1 1 2 7M3 4v7h6M12 7v5l4 2', back:'m10 5-7 7 7 7M3 12h18',
  stop:'M6 6h12v12H6Z', search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6',
  copy:'M9 9h12v12H9zM15 6V3H3v12h3', repeat:'M3 11a9 9 0 1 1 2 7M3 4v7h7',
  fork:'M6 15V3m0 12a3 3 0 1 1 0 6 3 3 0 1 1 0-6ZM18 9a3 3 0 1 1 0-6 3 3 0 1 1 0 6Zm0 0q0 9-9 9',
  trash:'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7', chat:'M20 3H4a1 1 0 0 0-1 1v16l5-3h12a1 1 0 0 0 1-1V4Z',
  pin:'m15 2 7 7-3 1-5 5-1 5-9-9 5-1 5-5zM3 21l6-6',
  plug:'m14 7 4-4m-1 7 4-4M7 11l6 6m-7-7 8 8M8 12l-2 2a3 3 0 1 0 4 4l2-2m-7 3-3 3M12 8l2-2 4 4-2 2',
  down:'m6 9 6 6 6-6', close:'m5 5 14 14M19 5 5 19'
};
export function Glyph({name,size=16}:{name:keyof typeof paths;size?:number}) {
  return <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" fill={name==='stop'?'currentColor':'none'}
    stroke="currentColor" strokeWidth={name==='more'?3:1.75} strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]}/></svg>;
}
