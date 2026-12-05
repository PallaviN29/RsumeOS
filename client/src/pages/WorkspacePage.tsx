import React from 'react';
import { WorkflowStepper } from '../components/WorkflowStepper';
import { DesignerCanvas } from '../components/DesignerCanvas';
import { PropertyInspector } from '../components/PropertyInspector';
import { WhatIfCalculator } from '../components/WhatIfCalculator';

export const WorkspacePage: React.FC = () => {
  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
      <WorkflowStepper />
      <div className="flex-1 flex min-h-0 overflow-hidden">
        <DesignerCanvas />
        <WhatIfCalculator />
        <PropertyInspector />
      </div>
    </div>
  );
};
