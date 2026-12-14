// BSIPs #88. Public roots are recomputed by each reader from its own chain view.
// Fixed four-leaf trees, native or test token, two direct transfers, scheme 1 and CIDv0.
use bigcurve::{BigCurve, Secp256k1, Secp256k1Scalar};
use bignum::{BigNum, Secp256k1_Fq, Secp256k1_Fr};
use keccak256::keccak256;

type Digest = [u8; 32];

fn root<let N: u32>(row: [u8; N], siblings: [Digest; 2], right: [bool; 2]) -> Digest {
    // 0x00 || leaf, 0x01 || left || right. The path is private.
    let mut leaf = [0; N + 1];
    for i in 0..N {
        leaf[i + 1] = row[i];
    }
    let mut h = keccak256(leaf, N + 1);
    for level in 0..2 {
        let mut node = [0; 65];
        node[0] = 1;
        for i in 0..32 {
            node[1 + i] = if right[level] {
                siblings[level][i]
            } else {
                h[i]
            };
            node[33 + i] = if right[level] {
                h[i]
            } else {
                siblings[level][i]
            };
        }
        h = keccak256(node, 65);
    }
    h
}

// Same private opening as the payment's trailing 32 bytes in stealth.mjs.
// No parent, role or root in the replay marker. It must survive rebatching.
fn payment<let N: u32>(
    row: [u8; N],
    chain: [u8; 8],
    parent: [u8; 46],
    role: [u8; 3],
    salt: Digest,
) -> Digest {
    let mut binding = [0; 97];
    let mut reuse = [0; 87];
    for i in 0..16 {
        binding[i] = "bsips/88/parent/".as_bytes()[i];
    }
    for i in 0..3 {
        binding[16 + i] = role[i];
    }
    for i in 0..32 {
        binding[19 + i] = salt[i];
    }
    for i in 0..46 {
        binding[51 + i] = parent[i];
    }
    let committed = keccak256(binding, 97);
    for i in 0..15 {
        reuse[i] = "bsips/88/reuse/".as_bytes()[i];
    }
    for i in 0..8 {
        reuse[15 + i] = chain[i];
    }
    for i in 0..32 {
        assert(committed[i] == row[32 + i], "wrong payment binding");
        reuse[23 + i] = row[i];
        reuse[55 + i] = salt[i];
    }
    keccak256(reuse, 87)
}

fn point(xy: [Digest; 2]) -> Secp256k1 {
    // Canonical field encodings, finite points, curve equation checked by constructor.
    Secp256k1::from_coordinates(
        Secp256k1_Fq::from_be_bytes(xy[0]),
        Secp256k1_Fq::from_be_bytes(xy[1]),
        false,
    )
}

fn scalar(bytes: Digest) -> Secp256k1Scalar {
    let k = Secp256k1_Fr::from_be_bytes(bytes);
    assert(k != Secp256k1_Fr::zero());
    Secp256k1Scalar::from_bignum(k)
}

fn compressed(p: Secp256k1) -> [u8; 33] {
    assert(!p.is_infinity());
    let mut out = [0; 33];
    out[0] = 2 + (p.y.to_be_bytes()[31] & 1);
    let x = p.x.to_be_bytes();
    for i in 0..32 {
        out[1 + i] = x[i];
    }
    out
}

fn receiver(tip: [u8; 118], spend: Secp256k1, view: Secp256k1, esk: Digest) {
    let k = scalar(esk);
    let ephemeral = compressed(Secp256k1::one().mul(k));
    for i in 0..33 {
        assert(ephemeral[i] == tip[84 + i], "announcement key mismatch");
    }
    let offset = keccak256(compressed(view.mul(k)), 33);
    assert(offset[0] == tip[117], "view tag mismatch");
    let dest = Secp256k1::evaluate_linear_expression([Secp256k1::one()], [scalar(offset)], [spend]);
    assert(!dest.is_infinity());
    let x = dest.x.to_be_bytes();
    let y = dest.y.to_be_bytes();
    let mut xy = [0; 64];
    for i in 0..32 {
        xy[i] = x[i];
        xy[32 + i] = y[i];
    }
    let hash = keccak256(xy, 64);
    for i in 0..20 {
        assert(hash[12 + i] == tip[64 + i], "wrong destination");
    }
}

fn main(
    chain: pub [u8; 8],
    parent: pub [u8; 46],
    spend: pub [Digest; 2],
    view: pub [Digest; 2],
    tip_root: pub Digest,
    fee_root: pub Digest,
    // tx hash || binding || destination || announcement key || view tag
    tip: [u8; 118],
    tip_path: [Digest; 2],
    tip_right: [bool; 2],
    tip_salt: Digest,
    // tx hash || binding
    fee: [u8; 64],
    fee_path: [Digest; 2],
    fee_right: [bool; 2],
    fee_salt: Digest,
    esk: Digest,
) -> pub [Digest; 2] {
    assert(root(tip, tip_path, tip_right) == tip_root, "tip membership");
    assert(root(fee, fee_path, fee_right) == fee_root, "fee membership");
    let mut same_tx = true;
    for i in 0..32 {
        same_tx = same_tx & (tip[i] == fee[i]);
    }
    assert(!same_tx);
    let tip_id = payment(tip, chain, parent, "tip".as_bytes(), tip_salt);
    let fee_id = payment(fee, chain, parent, "fee".as_bytes(), fee_salt);
    receiver(tip, point(spend), point(view), esk);
    [tip_id, fee_id]
}
