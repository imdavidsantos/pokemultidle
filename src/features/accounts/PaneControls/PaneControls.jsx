import React, { useState } from 'react';
import './PaneControls.css';
import useHelpActions from './components/useHelpActions';
import VolumeControl from './components/VolumeControl';
import TwitchPontosPanel from '../../stream/panels/TwitchPontosPanel/TwitchPontosPanel';
import KickPontosPanel from '../../stream/panels/KickPontosPanel/KickPontosPanel';
import ZoomControl from './components/ZoomControl';
import ModeToggles from './components/ModeToggles';
import PaneActions from './components/PaneActions';
import ConfigPanel from './components/ConfigPanel';
import StatusDot from './components/StatusDot';
import UsoConta from './components/UsoConta';
import BoostTempo from './components/BoostTempo';
import HelpMenu from './HelpMenu/HelpMenu';

export default function PaneControls({
  account, focused, canRemove, onChange, onToggleFocus,
  onRemove, onReload, onCopySheet,
  onToggleUltraJogo, onResetData,
}) {
  const [painel, setPainel] = useState(null);
  const alternar = (nome) => setPainel((p) => (p === nome ? null : nome));

  const ligado = account.enabled !== false;

  const helpActions = useHelpActions({
    onCopySheet,
    onToggleUltraJogo,
    onToggleTwitch: () => alternar('twitch'),
    onToggleKick: () => alternar('kick'),
  });

  return (
    <div className="controls">
      <StatusDot ligado={ligado} />

      <div className="controls__anchor">
        <button
          className={`controls__btn ${painel === 'config' ? 'is-on' : ''}`}
          onClick={() => alternar('config')}
          title="Configurações"
          aria-label="Configurações"
          aria-expanded={painel === 'config'}
        >
          ⚙
        </button>
        {painel === 'config' && (
          <ConfigPanel
            slot={account.slot}
            ligado={ligado}
            onTogglePower={() => onChange({ enabled: !ligado })}
            onReset={() => onResetData?.()}
            onClose={() => setPainel(null)}
          />
        )}
      </div>

      <VolumeControl muted={account.muted} volume={account.volume} onChange={onChange} />
      <ZoomControl
        zoom={account.zoom}
        open={painel === 'zoom'}
        onToggle={() => alternar('zoom')}
        onChange={onChange}
      />
      <ModeToggles phone={account.phone} onChange={onChange} />

      <UsoConta slot={account.slot} />

      <BoostTempo slot={account.slot} />

      <HelpMenu actions={helpActions} />

      <PaneActions
        focused={focused}
        canRemove={canRemove}
        onReload={onReload}
        onToggleFocus={onToggleFocus}
        onRemove={onRemove}
      />
      {painel === 'twitch' && (
        <TwitchPontosPanel slot={account.slot} nome={account.name} onClose={() => setPainel(null)} />
      )}
      {painel === 'kick' && (
        <KickPontosPanel slot={account.slot} nome={account.name} onClose={() => setPainel(null)} />
      )}
    </div>
  );
}
