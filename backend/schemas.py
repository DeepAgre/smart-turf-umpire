from typing import Any, Literal, Optional
from pydantic import BaseModel

ReviewType = Literal["WIDE_BALL", "NO_BALL"]
DecisionMode = Literal["USE_AI", "OVERRIDE_AI", "INCONCLUSIVE"]
CallLabel = Literal["WIDE_BALL", "NO_BALL", "FAIR_DELIVERY", "INCONCLUSIVE"]


class UmpireDecisionInput(BaseModel):
    decision_mode: DecisionMode
    final_call: Optional[CallLabel] = None
    notes: str = ""
