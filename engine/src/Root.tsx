import { Composition } from "remotion";
import { FPS, LyricVideo, calculateLyricMetadata, type LyricVideoProps } from "./LyricVideo";

export const RemotionRoot: React.FC = () => {
  return (
    <Composition
      id="LyricVideo"
      component={LyricVideo}
      durationInFrames={FPS * 30}
      fps={FPS}
      width={1080}
      height={1920}
      defaultProps={{ slug: "demo", fullSong: false } satisfies LyricVideoProps}
      calculateMetadata={calculateLyricMetadata}
    />
  );
};
