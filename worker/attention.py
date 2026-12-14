"""Attention plus rapide pour Wan 2.2 : SageAttention 1.0.6 (thu-ml, licence BSD-3, noyaux Triton, sans compilation).

Q et K passent en int8 pour le produit QKᵀ, le reste en 16 bits. Sur la RTX 4090 (essai du 11/12/2026, combat près
d'une cascade, 4 étapes) : 480p 5 s 80 → 73 s, 720p 5 s 209 → 160 s, 480p 10 s 133 s, images identiques à l'œil.

Branchée en remplaçant torch.nn.functional.scaled_dot_product_attention : diffusers (attention « native ») l'appelle
avec des tenseurs (lot, têtes, jetons, dimension). Seuls les cas sûrs passent par Sage (pas de masque, pas de causal,
dimension 64 ou 128, 16 bits) ; tout le reste, et toute erreur (carte non gérée), garde l'attention de PyTorch.
SAGE=0 la coupe.
"""

import os

import torch
import torch.nn.functional as F

_SDPA = F.scaled_dot_product_attention
ETAT = {"active": False, "en_panne": False}


def _sage_ou_sdpa(*args, **kw):
    q, k, v = (list(args) + [kw.get("query"), kw.get("key"), kw.get("value")][len(args):])[:3]
    if (
        not ETAT["en_panne"]
        and kw.get("attn_mask") is None
        and not kw.get("is_causal")
        and kw.get("scale") is None
        and not kw.get("enable_gqa")
        and len(args) <= 3
        and q is not None
        and q.dim() == 4
        and q.shape[-1] in (64, 128)
        and q.dtype in (torch.float16, torch.bfloat16)
        and q.is_cuda
    ):
        try:
            from sageattention import sageattn

            return sageattn(q.contiguous(), k.contiguous(), v.contiguous(), tensor_layout="HND", is_causal=False)
        except Exception as e:  # carte ou version non gérée : attention de PyTorch jusqu'à la fin
            ETAT["en_panne"] = True
            print(f"SageAttention coupée ({type(e).__name__} : {e}) : attention de PyTorch")
    return _SDPA(*args, **kw)


class sans_sage:
    """Le temps d'un bloc, l'attention de PyTorch : Qwen-Image-Edit a des valeurs trop grandes pour le QKᵀ en int8, ses
    photos sortaient entièrement noires (NaN) depuis l'arrivée de SageAttention (11/12/2026)."""

    def __enter__(self):
        self.avant = F.scaled_dot_product_attention
        F.scaled_dot_product_attention = _SDPA

    def __exit__(self, *_):
        F.scaled_dot_product_attention = self.avant


def activer():
    """Branche SageAttention si elle est installée (et si SAGE ne vaut pas 0). Renvoie True si elle est branchée."""
    if os.environ.get("SAGE", "1") == "0" or ETAT["active"]:
        return ETAT["active"]
    try:
        import sageattention  # noqa: F401
    except ImportError:
        print("SageAttention absente : attention de PyTorch")
        return False
    F.scaled_dot_product_attention = _sage_ou_sdpa
    ETAT["active"] = True
    print("SageAttention branchée (QKᵀ en int8)")
    return True
