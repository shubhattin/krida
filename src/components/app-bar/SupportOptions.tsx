'use client';

import React, { useEffect, useRef, useState } from 'react';
import Icon from '~/tools/Icon';
import {
  ContributeIcon,
  PatreonIcon,
  PayPalIcon,
  RazorpayIcon,
  UPIIcon,
  YoutubeIcon
} from '../icons';
import { cn } from '~/lib/utils';
import { Dialog, DialogContent, DialogHeader, DialogTrigger } from '~/components/ui/dialog';
import { useCloseOnNavigate } from '~/hooks/useCloseOnNavigate';
import ImageSpan from '../ImageSpan';
import { DialogTitle } from '~/components/ui/dialog';

// Main component
const SupportOptions = () => {
  const [open, setOpen] = useState(false);
  useCloseOnNavigate(() => setOpen(false));

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger>
        <span
          className={cn(
            '-mt-1 rounded-md px-1 py-2 font-semibold outline-hidden select-none hover:bg-gray-200 sm:px-2 dark:hover:bg-gray-700',
            'mr-3 space-x-1.5 sm:mr-3'
          )}
        >
          <Icon src={ContributeIcon} className="text-3xl text-rose-500 dark:text-rose-300" />
          <span className="hidden text-sm font-semibold sm:inline">Support Our Projects</span>
        </span>
      </DialogTrigger>
      <DialogContent className="w-80 bg-slate-200 p-3 dark:bg-gray-900">
        <DialogHeader>
          <DialogTitle>
            <div className="text-center text-lg font-bold text-amber-700 dark:text-orange-400">
              <div>Support Our Projects</div>
              <div className="text-sm">Pay as you wish</div>
            </div>
          </DialogTitle>
        </DialogHeader>
        <SupportOptionsContent />
      </DialogContent>
    </Dialog>
  );
};

export default SupportOptions;

// Support options content as a separate component
const SupportOptionsContent: React.FC = () => {
  const UPI_ID = 'thesanskritchannel@okicici';
  const UPI_ID_LINK = (() => {
    const name = encodeURIComponent('The Sanskrit Channel');
    return `upi://pay?pa=${UPI_ID}&pn=${name}&cu=INR`;
  })();

  const qrCanvasRef = useRef<HTMLCanvasElement>(null);
  const darkColor = '#000000';
  const lightColor = '#ffffff';
  const CANVAS_SIZE = 146;

  useEffect(() => {
    let cancelled = false;
    void import('qrcode').then(({ default: QRCode }) => {
      if (cancelled || !qrCanvasRef.current) return;
      return QRCode.toCanvas(qrCanvasRef.current, UPI_ID_LINK, {
        width: CANVAS_SIZE,
        margin: 1.2,
        color: {
          dark: darkColor,
          light: lightColor
        }
      });
    });
    return () => {
      cancelled = true;
    };
  }, [UPI_ID_LINK]);

  return (
    <div>
      <div className="text-sm font-semibold underline">One-Time Contributions :</div>
      <div className="mt-2">
        <div className="mb-0.5 flex justify-center text-center text-sm">
          <a
            href={UPI_ID_LINK}
            target="_blank"
            className="ml-1 outline-hidden select-none"
            rel="noopener noreferrer"
          >
            <Icon src={UPIIcon} className="-mt-1.5 text-3xl" /> UPI :{' '}
            <span className="text-sm text-blue-600 outline-hidden hover:text-blue-500 dark:text-blue-400 dark:hover:text-blue-300">
              {UPI_ID}
            </span>
          </a>
        </div>
        <div className="flex justify-center">
          <canvas
            ref={qrCanvasRef}
            // Final size and colour up front, so the dialog does not move when the QR code draws.
            className="block bg-white"
            style={{ width: CANVAS_SIZE, height: CANVAS_SIZE }}
            height={CANVAS_SIZE}
            width={CANVAS_SIZE}
          ></canvas>
          <div
            style={{ width: CANVAS_SIZE, height: CANVAS_SIZE }}
            className="absolute flex items-center justify-center"
          >
            <ImageSpan
              src="/img/tsc_icon_64.png"
              className="size-10 rounded-full bg-white p-1 shadow-md"
            />
          </div>
        </div>
        <div className="mt-0 space-y-1">
          <a
            href="https://pages.razorpay.com/thesanskritchannel"
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-center"
            title="Support us on Razorpay"
          >
            <Icon src={RazorpayIcon} className="-my-12 -mt-3 text-7xl" />
            <span className="mt-2 ml-1 text-sm text-blue-600 hover:text-blue-500 dark:text-blue-400 dark:hover:text-blue-300">
              rzp.com/thesanskritchannel
            </span>
          </a>
          <a
            href="https://www.paypal.me/thesanskritchannel"
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-center"
            title="Support us on Paypal"
          >
            <Icon src={PayPalIcon} className="-mt-3 text-2xl" />
            <span className="ml-1 text-sm text-blue-600 hover:text-blue-500 dark:text-blue-400 dark:hover:text-blue-300">
              paypal.me/thesanskritchannel
            </span>
          </a>
        </div>
      </div>

      <div className="mt-4 text-sm font-semibold underline">Monthly Memberships :</div>
      <div className="mt-[0.2rem] space-y-1">
        <a
          href="https://www.patreon.com/thesanskritchannel"
          target="_blank"
          className="flex items-center justify-center space-x-2.5 pt-1"
          title="Support us on Patreon"
        >
          <Icon src={PatreonIcon} className="-mt-1 inline-block text-xl dark:bg-white" />
          <span className="text-sm text-blue-600 hover:text-blue-500 dark:text-blue-400 dark:hover:text-blue-300">
            Join on Patreon
          </span>
        </a>
        <a
          href="https://www.youtube.com/channel/UCqFg6QnwgtVHo1iFgpxrx-A/join"
          target="_blank"
          title="Support us on Youtube"
          className="flex items-center justify-center space-x-2"
        >
          <Icon src={YoutubeIcon} className="text-2xl text-[red]" />
          <span className="text-sm text-blue-600 hover:text-blue-500 dark:text-blue-400 dark:hover:text-blue-300">
            Join on YouTube
          </span>
        </a>
      </div>
    </div>
  );
};
