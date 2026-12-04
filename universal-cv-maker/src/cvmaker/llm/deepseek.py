"""DeepSeek LLM integration."""
import json
from langchain_deepseek import ChatDeepSeek
from .base import Usage, LLMError

class DeepSeekLLM:
    """Call DeepSeek API for JSON responses."""
    
    def __init__(self, api_key: str, model: str = "deepseek-chat", timeout: float = 120.0):
        self._chat = ChatDeepSeek(
            model=model,
            api_key=api_key,
            temperature=0.2,
            timeout=timeout,
            max_retries=2,
            max_tokens=8000,
        )
        self.usage: list[Usage] = []
    
    def complete_json(self, prompt: str, system: str, user: str, schema: type) -> dict:
        """Complete with JSON schema."""
        runnable = self._chat.with_structured_output(schema, method="json_mode", include_raw=True)
        system_msg = system + "\n\nReply with ONE json object matching:\n" + json.dumps(schema.model_json_schema())
        messages = [("system", system_msg), ("user", user)]
        
        for attempt in range(3):
            out = runnable.invoke(messages)
            meta = out.get("raw", {}).usage_metadata or {}
            self.usage.append(Usage(prompt, meta.get("input_tokens", 0), meta.get("output_tokens", 0)))
            
            if out.get("parsing_error") is None and out.get("parsed") is not None:
                return out["parsed"]
            
            error = str(out.get("parsing_error", ""))[:800]
            messages = [
                ("system", system_msg),
                ("user", user),
                ("assistant", str(out.get("raw", {}).content or "")),
                ("user", f"Invalid JSON: {error}\nReturn corrected JSON only."),
            ]
        
        raise LLMError(f"{prompt}: no valid JSON after 3 attempts")
