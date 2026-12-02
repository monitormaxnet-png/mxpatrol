import { useState, type ReactNode } from 'react';

type MxPatrolVideoBackgroundProps = {
  children: ReactNode;
  fallbackImage?: string;
  shadeClassName?: string;
  shellClassName?: string;
};

export function MxPatrolVideoBackground({ children, fallbackImage = '/mxpatrol-background-fallback.jpg', shadeClassName = '', shellClassName = '' }: MxPatrolVideoBackgroundProps) {
  const [videoFailed, setVideoFailed] = useState(false);
  const [videoPlaying, setVideoPlaying] = useState(false);

  return (
    <div className={['mx-video-shell', shellClassName, videoFailed ? 'mx-video-shell--fallback-only' : '', videoPlaying ? 'mx-video-shell--video-playing' : ''].filter(Boolean).join(' ')}>
      <div className='mx-video-fallback' style={{ backgroundImage: `url("${fallbackImage}")` }} aria-hidden='true' />
      <video
        className='mx-video-background'
        autoPlay
        muted
        loop
        playsInline
        preload='auto'
        poster={fallbackImage}
        src='/mxpatrol-background.mp4'
        aria-hidden='true'
        onLoadedData={() => setVideoFailed(false)}
        onCanPlay={() => setVideoFailed(false)}
        onPlaying={() => { setVideoFailed(false); setVideoPlaying(true); }}
        onWaiting={() => setVideoPlaying(false)}
        onStalled={() => setVideoPlaying(false)}
        onPause={() => setVideoPlaying(false)}
        onError={() => { setVideoFailed(true); setVideoPlaying(false); }}
      />
      <div className={['mx-video-shade', shadeClassName].filter(Boolean).join(' ')} aria-hidden='true' />
      <div className='mx-video-interface'>{children}</div>
    </div>
  );
}
