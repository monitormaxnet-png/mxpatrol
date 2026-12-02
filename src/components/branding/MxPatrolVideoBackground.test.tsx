import { fireEvent, render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { MxPatrolVideoBackground } from './MxPatrolVideoBackground';

describe('MX Patrol login background', () => {
  it('keeps the static frame visible until the video is playing and after playback stalls', () => {
    const { container } = render(
      <MxPatrolVideoBackground shellClassName="mx-login" fallbackImage="/mxpatrol-background-fallback.webp">
        <span>Login</span>
      </MxPatrolVideoBackground>,
    );
    const shell = container.firstElementChild as HTMLElement;
    const fallback = container.querySelector('.mx-video-fallback') as HTMLElement;
    const video = container.querySelector('video') as HTMLVideoElement;

    expect(fallback.style.backgroundImage).toContain('/mxpatrol-background-fallback.webp');
    expect(video).toHaveAttribute('poster', '/mxpatrol-background-fallback.webp');
    expect(video).toHaveAttribute('src', '/mxpatrol-background.mp4');
    expect(shell).not.toHaveClass('mx-video-shell--video-playing');

    fireEvent.canPlay(video);
    expect(shell).not.toHaveClass('mx-video-shell--video-playing');
    fireEvent.playing(video);
    expect(shell).toHaveClass('mx-video-shell--video-playing');
    fireEvent.waiting(video);
    expect(shell).not.toHaveClass('mx-video-shell--video-playing');
    fireEvent.playing(video);
    fireEvent.stalled(video);
    expect(shell).not.toHaveClass('mx-video-shell--video-playing');
    fireEvent.playing(video);
    fireEvent.error(video);
    expect(shell).toHaveClass('mx-video-shell--fallback-only');
    expect(shell).not.toHaveClass('mx-video-shell--video-playing');
  });

  it('leaves other pages on their existing fallback asset', () => {
    const { container } = render(<MxPatrolVideoBackground shellClassName="mx-dashboard-video-shell"><span>Dashboard</span></MxPatrolVideoBackground>);
    expect(container.querySelector('video')).toHaveAttribute('poster', '/mxpatrol-background-fallback.jpg');
  });
});
