import { Button, Icon, Inline, STAGE_WIDTH } from "@reemoat/ui";
import { MessageSquarePlus } from "lucide-react";
import type { ReactNode } from "react";
import { Scene } from "../scene/Scene";

export function FirstAgent({ onPress }: { onPress: () => void }): ReactNode {
  return (
    <div className="sc-first">
      <div role="status" className="sr-only">
        <span role="heading" aria-level={2}>Build your first agent</span>
      </div>
      <div className="sc-first-hold">
        <div className={`w-full max-w-full ${STAGE_WIDTH}`}>
          <Scene
            name="service"
            onPress={onPress}
            under={
              <div className="relative flex">
                <Button wide kind="primary" onClick={onPress}>
                  <Inline gap="xs" wrap={false}>
                    <Icon as={MessageSquarePlus} size={16} />
                    <span>Start a chat</span>
                  </Inline>
                </Button>
                <span className="sc-v-glow" data-n="glow" aria-hidden="true">
                  <i data-n="glow.run" />
                </span>
              </div>
            }
          />
        </div>
      </div>
    </div>
  );
}
