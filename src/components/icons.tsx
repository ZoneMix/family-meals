import type { ReactNode } from "react";

const icon = (children: ReactNode) =>
  function Icon({ size = 20 }: { size?: number }) {
    return (
      <svg
        className="icon"
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        {children}
      </svg>
    );
  };

export const Book = icon(<path d="M12 6.500C10 5 7 4.500 4 5v13c3-.5 6 0 8 1.500 2-1.500 5-2 8-1.500V5c-3-.5-6 0-8 1.500ZM12 6.500v13" />);
export const Calendar = icon(<><rect x="4" y="5" width="16" height="15" rx="2" /><path d="M4 10h16M8 3v4M16 3v4" /></>);
export const Jar = icon(<path d="M7 4h10M8 4v3l-1.500 2v9a2 2 0 0 0 2 2h7a2 2 0 0 0 2-2V9L16 7V4M6.500 12h11M6.500 16h11" />);
export const Cart = icon(<><path d="M3 5h2l2.500 10h10L20 8H6" /><circle cx="9" cy="19" r="1.300" /><circle cx="16" cy="19" r="1.300" /></>);
export const Pot = icon(<path d="M5 10h14v6a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3v-6ZM3 10h18M9 7c0-1.500 1-1.500 1-3M14 7c0-1.500 1-1.500 1-3" />);
export const Tick = icon(<path d="m5 12.500 4.500 4.500L19 7.500" />);
export const Ready = icon(<><circle cx="12" cy="12" r="9" /><path d="m8 12.500 2.800 2.800L16 9.500" /></>);
export const Draft = icon(<path d="m4 20 1-4L16.500 4.500a2.100 2.100 0 0 1 3 3L8 19l-4 1Z" />);
export const Alert = icon(<><circle cx="12" cy="12" r="9" /><path d="M12 7.500v5.500M12 16.500v.01" /></>);
export const Warning = icon(<path d="M12 4 2.800 19.500h18.400L12 4ZM12 10v4.500M12 17v.01" />);
export const Barcode = icon(<path d="M4 6v12M7.500 6v12M10 6v12M14 6v12M16.500 6v12M20 6v12" />);
export const Plus = icon(<path d="M12 5v14M5 12h14" />);
export const Minus = icon(<path d="M5 12h14" />);
export const Close = icon(<path d="M6 6l12 12M18 6 6 18" />);
export const Left = icon(<path d="m14 6-6 6 6 6" />);
export const Right = icon(<path d="m10 6 6 6-6 6" />);
export const Change = icon(<path d="M4 9h14l-4-4M20 15H6l4 4" />);
export const Same = icon(<path d="M6 9.500h12M6 14.500h12" />);
export const Missing = icon(<><circle cx="12" cy="12" r="9" strokeDasharray="3 3" /><path d="M9 12h6" /></>);
export const Cannot = icon(<><circle cx="12" cy="12" r="9" /><path d="m9 9 6 6M15 9l-6 6" /></>);
export const Clock = icon(<><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3.500 2" /></>);
export const Link = icon(<path d="M10 14a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.700-5.700l-1 1M14 10a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.700 5.700l1-1" />);
export const Out = icon(<path d="M9 6H6v12h12v-3M13 5h6v6M19 5l-8 8" />);
export const Copy = icon(<><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" /></>);
export const Undo = icon(<path d="M8 5 4 9l4 4M4 9h10a5.500 5.500 0 0 1 0 11H9" />);
export const Offline = icon(<path d="M3 4l18 16M5 12.500a10 10 0 0 1 4-2.300M12.800 9.500a10 10 0 0 1 6.200 3M8.500 16a5 5 0 0 1 6-.6M12 19.500v.01M2 8.800a15 15 0 0 1 3.300-2.200M9.500 5.200A15 15 0 0 1 22 8.800" />);
export const Sending = icon(<path d="M12 19V6M6 12l6-6 6 6" />);
export const Photo = icon(<><rect x="4" y="6" width="16" height="13" rx="2" /><path d="M8 6l1.500-2h5L16 6" /><circle cx="12" cy="12.500" r="3" /></>);
