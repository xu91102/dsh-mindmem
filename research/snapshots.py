"""Build role-visible MindMem snapshots before blind response generation or manual review."""
from client import MemoryClient
from protocol import visible_history


async def build(raw, consolidator, embed):
    """Index one raw role timeline. Rubrics and expected answers stay outside every provider call."""
    role, cutoff = raw["role"], raw["cutoff"]
    timeline = visible_history(raw["history"], role, cutoff)
    identity, scene = raw["identity"], raw["scene"]
    if not all(isinstance(x, str) and x.strip() for x in (identity, scene, raw["task"])):
        raise ValueError("Missing public role, scene or task")
    if not callable(embed):
        raise ValueError("A dense retrieval provider is required")
    history, keys = [], {}
    with MemoryClient(consolidator, embed, role=role) as memory:
        for i, event in enumerate(timeline, 1):
            if not all(isinstance(event[f], str) and event[f].strip() for f in ("speaker", "text")):
                raise ValueError("Missing speaker or dialogue")
            result = await memory.add([dict(role=event["speaker"], content=event["text"])],
                                      raw["user"], timestamp=event["time"])
            keys[i] = event["key"]
            history.append(dict(key=keys[i], time=event["time"], visible_to=[role],
                                quote=result["results"][0]["memory"]))
        await memory.flush()
        states = memory.groups()
        for group in states.values():
            for state in group:
                state["time"] = max(timeline[k - 1]["time"] for k in state["sources"])
                state["sources"] = [keys[k] for k in state["sources"]]
                state["key"] = f'state-{state["id"]}'
        first = max(memory.slots, default=0) + 1

        async def snapshot(task, direct):
            if not isinstance(task, str) or not task.strip():
                raise ValueError("Missing question")
            context = [] if direct else [dict(key=r["key"], time=r["time"], quote=r["quote"]) for r in history[-10:]]
            current = dict(task=task, role=role, identity=identity, context=context)
            if not direct:
                current["scene"] = scene
            query = "\n".join([current.get("scene", ""), *(x["quote"] for x in context), task]).strip()
            top = await memory.candidates(query, raw["user"], 20) if history else []
            candidates = [dict(id=i, key=keys[r["id"]], time=r["created_at"], quote=r["memory"])
                          for i, r in enumerate(top, first)]
            return dict(user=raw["user"], cutoff=cutoff, history=history,
                        frame=dict(**current, states=states, candidates=candidates))

        row = await snapshot(raw["task"], False)
        for label in ("id", "dimension", "gold"):
            if label in raw:
                row[label] = raw[label]
        row["dqa"] = []
        for item in raw.get("dqa", []):
            answer = await snapshot(item["task"], True)
            answer.update(answer_points=item["answer_points"], paraphrases=item.get("paraphrases", []))
            row["dqa"].append(answer)
        return row
