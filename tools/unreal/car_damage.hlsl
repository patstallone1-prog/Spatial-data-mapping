// A damaged car as it is drawn: its body bent by the field of docs/city/car-dents.mjs, its paint scraped to primer and steel, its
// glass crazed or gone, its lamps broken, holes where it was shot. One text for two: Unreal's material nodes (car_damage_setup.py
// wraps it in a struct) and the page that looks at it without Unreal (docs/city/car-damage.html, as GLSL by a handful of defines).
// Only a car with damage wears a material with this in it.
//
// Places are the model's own: metres, x to the car's right, y up, z to its rear. The table (KD_T) holds a car in 288 x 9 places
// from line Row * 9: car-dents.mjs rowOf.

#define KD_W 288.0
#define KD_H 9.0

float4 KdLine(KD_TEX, float Row, float I) { return KD_LOAD(I, Row * KD_H + 8.0); }

// How far the body has gone at P, and how much the sheet there is shortened.
float4 KdField(KD_TEX, float3 P, float Row)
{
    float3 Half = KdLine(KD_ARG, Row, 0.0).xyz;
    float3 Lo = float3(-Half.x, 0.0, -Half.z) - 0.06, Size = float3(Half.x * 2.0, Half.y, Half.z * 2.0) + 0.12;
    float3 G = clamp((P - Lo) / Size, 0.0, 1.0) * float3(11.0, 7.0, 23.0);
    float K = min(floor(G.z), 22.0);
    float2 At = float2(K * 12.0 + 0.5 + G.x, Row * KD_H + 0.5 + G.y);
    return lerp(KD_SAMPLE(At), KD_SAMPLE(At + float2(12.0, 0.0)), G.z - K);
}

float KdHash(float3 P) { P = frac(P * 0.3183 + float3(0.11, 0.17, 0.13)); P *= 17.0; return frac(P.x * P.y * P.z * (P.x + P.y + P.z)); }
float KdNoise(float3 P)
{
    float3 I = floor(P), F = frac(P); F = F * F * (3.0 - 2.0 * F);
    float2 E = float2(0.0, 1.0);
    return lerp(lerp(lerp(KdHash(I), KdHash(I + E.yxx), F.x), lerp(KdHash(I + E.xyx), KdHash(I + E.yyx), F.x), F.y),
                lerp(lerp(KdHash(I + E.xxy), KdHash(I + E.yxy), F.x), lerp(KdHash(I + E.xyy), KdHash(I + E.yyy), F.x), F.y), F.z);
}

// Where a place of the body has gone. Sheet metal does not ripple: pressed together it folds, a few times, sharp at the crease and
// flat between, for its length has to go somewhere (Open Road's Deformer, MIT, has the crumple; the folds are ours). By where the
// place is alone, never by the way its corner faces: two corners at one place go together, and no seam opens.

// Flat-sided, -1..1 over one turn of T, its tips a little round. Each fold its own height, and no two the same width.
float KdPleat(float T, float Id)
{
    T += 0.16 * sin(T * 2.1 + Id) + Id * 0.37;
    float High = 0.6 + 0.4 * KdHash(float3(floor(T + 0.25), Id, 7.0));
    return asin(0.995 * sin(6.2832 * T)) * 0.677 * High;
}
float4 KdBend(KD_TEX, float3 P, float Row)
{
    float4 F = KdField(KD_ARG, P, Row);
    float Far = length(F.xyz);
    if (Far < 0.0005) return float4(0.0, 0.0, 0.0, 0.0);
    float3 Half = KdLine(KD_ARG, Row, 0.0).xyz;
    // None at all where the blow was slight, and none behind what was crushed.
    float Hard = smoothstep(0.13, 0.30, KdLine(KD_ARG, Row, 2.0).y), C = min(F.w, 0.8), In = smoothstep(0.10, 0.34, C) * Hard;
    if (In < 0.001) return float4(F.xyz, 0.0);
    float3 Way = F.xyz / Far, Q = (P - float3(0.0, Half.y * 0.45, 0.0)) / float3(Half.x, Half.y * 0.55, Half.z);
    float3 Out = normalize(Q * Q * Q + Way * 0.001); Out = normalize(Out - Way * dot(Out, Way) * 0.9 + 0.0001);
    // The creases lie across the blow: across the hood and down the fenders for one on an end, along the doors for one on a side. Along
    // the car's own lines, not the way each place went, or they would be as many again wherever that turns.
    float Long = clamp(Half.z * 0.17, 0.34, 0.6), Id = frac(Half.x * 7.3 + Half.z * 3.1), End = smoothstep(0.35, 0.75, abs(Way.z));
    // (Two sets of straight creases that cross make flat faces with sharp edges between; one alone is a washboard.)
    float Ends = KdPleat((P.z + 0.16 * abs(P.x + 0.2 * (Id - 0.5))) / Long, Id) * 0.64 + KdPleat((P.x * 0.85 + P.z * 0.6 + P.y * 0.5) / (Long * 1.45), Id + 1.0) * 0.5;
    float Sides = KdPleat((P.y * 1.1 + P.z * 0.25) / (Long * 1.5), Id + 2.0) * 0.24 + KdPleat((P.z * 0.8 - P.y * 0.6) / (Long * 2.1), Id + 3.0) * 0.2;
    // As high as a sheet so long stands when it is so much shorter; and the hood goes up in its middle, as a tent.
    float High = Long * 0.40 * sqrt(max(0.0, C * (2.0 - C))), Mid = 1.0 - saturate(abs(P.x) / (Half.x * 0.85)), Up = saturate(Out.y * 1.3 - 0.3);
    float Fold = lerp(Sides, Ends, End), Tent = Up * End * Mid * 0.7;
    float Lift = High * (Fold * lerp(0.55, 1.0, max(Mid, 1.0 - Up)) + Tent) * In;
    return float4(F.xyz + Out * clamp(Lift, -0.09, 0.2), Fold * In);
}
float3 KdMove(KD_TEX, float3 P, float Row) { return KdBend(KD_ARG, P, Row).xyz; }
// What is inside (seats, door cards): as far as the sheet in front of it, and a little more, or a dented door has them coming through it.
float3 KdInner(KD_TEX, float3 P, float Row)
{
    float3 F = KdField(KD_ARG, P, Row).xyz, Half = KdLine(KD_ARG, Row, 0.0).xyz, Q = P / float3(Half.x, Half.y, Half.z);
    for (int I = 1; I < 4; I++) { float3 A = P; if (abs(Q.x) > 0.25) A.x += sign(P.x) * 0.07 * float(I); A = clamp(A, -Half, Half); float3 G = KdField(KD_ARG, A, Row).xyz; if (dot(G, G) > dot(F, F)) F = G; }
    float Far = length(F);
    return Far > 0.0005 ? F * (1.0 + 0.06 * saturate(Far * 12.0) / Far) : float3(0.0, 0.0, 0.0);
}

// The way the bent body faces at P, which faced N.
float3 KdFace(KD_TEX, float3 P, float3 N, float Row)
{
    float3 T = normalize(cross(N, abs(N.y) < 0.9 ? float3(0.0, 1.0, 0.0) : float3(1.0, 0.0, 0.0))), B = cross(N, T);
    // (On a tall body the lattice is coarse: taken over a wider step there, or every cell of it shows as a straight line.)
    float E = 0.012 + 0.4 * max(0.0, KdLine(KD_ARG, Row, 0.0).y / 7.0 - 0.24);
    float3 M = KdMove(KD_ARG, P, Row);
    float3 X = T * E + KdMove(KD_ARG, P + T * E, Row) - M, Y = B * E + KdMove(KD_ARG, P + B * E, Row) - M;
    float3 R = cross(X, Y); float L = length(R);
    if (L < 1e-9) return N;
    R /= L; float Out = dot(R, N); R -= N * min(0.0, Out) * 2.0;
    // (A sheet pressed together stands on edge in its folds: leant back a little to how it lay. Flat sides stay flat.)
    return normalize(R + N * 0.12);
}

// The paint at P: how much of it is down to the primer, how much to the steel, how much is a hole, and how dulled it is.
float4 KdPaint(KD_TEX, float3 P, float3 N, float Row)
{
    float4 Head = KdLine(KD_ARG, Row, 0.0), F = KdField(KD_ARG, P, Row);
    float Grain = KdNoise(P * 55.0), Fine = KdNoise(P * 190.0), Far = length(F.xyz);
    // Flaked off along the folds, and where it went in hard.
    float Fold = KdBend(KD_ARG, P, Row).w, Crease = saturate(F.w * 2.0 - 0.1) * saturate(Far * 7.0), Flake = Crease * 0.16 + smoothstep(0.62, 0.95, abs(Fold)) * 0.3 + KdNoise(P * 17.0) * 0.34 + Grain * 0.3 + Fine * 0.12;
    float Primer = smoothstep(0.90, 0.95, Flake), Steel = smoothstep(0.99, 1.05, Flake), Hole = 0.0, Dull = saturate(Far * 2.5) * 0.5 + Crease * 0.5;
    int Count = int(Head.w + 0.5);
    for (int I = 0; I < 34; I++)
    {
        if (I >= Count) break;
        float4 A = KdLine(KD_ARG, Row, 3.0 + 2.0 * float(I)), B = KdLine(KD_ARG, Row, 4.0 + 2.0 * float(I));
        if (A.w > 0.5)
        {
            // Scraped from A to B: lines as the thing ran along, broken here and there, deepest in the middle of them.
            float Deep = (A.w - 1.0) * 2.0;
            float3 L = B.xyz - A.xyz; float Long = max(length(L), 0.02); L /= Long;
            float3 D = P - A.xyz; float T = dot(D, L); float3 Off = D - L * T;
            float Aside = length(Off), Past = max(max(-T, T - Long), 0.0);
            if (Aside > B.w * 1.6 || Past > 0.12) continue;
            float V = Off.y + Off.x * 0.37 + Off.z * 0.37;
            float Lines = KdNoise(float3(V * 620.0, T * 5.0, float(I) * 7.0)) * 0.55 + KdNoise(float3(V * 210.0, T * 2.3, float(I) * 3.0 + 40.0)) * 0.65;
            float Edge = 1.0 - smoothstep(B.w * 0.35, B.w * 1.5, Aside + Past * 0.6 + (Grain - 0.5) * 0.03);
            float Hurt = Lines * Edge * (0.75 + 0.5 * Deep);
            Primer = max(Primer, smoothstep(0.44, 0.52, Hurt)); Steel = max(Steel, smoothstep(0.66 - 0.16 * Deep, 0.76 - 0.16 * Deep, Hurt)); Dull = max(Dull, Edge * 0.7);
        }
        else if (dot(N, B.xyz) < 0.25)
        {
            // Shot through: the hole, bright steel bent in round it, the paint off in a ragged ring.
            float3 D = P - A.xyz; float R = length(D - B.xyz * dot(D, B.xyz)); if (abs(dot(D, B.xyz)) > 0.3 || R > 0.07) continue;
            float Turn = atan2(D.y, D.x + D.z), Ragged = (KdNoise(float3(Turn * 2.3, float(I) * 5.0, 1.0)) - 0.5);
            Hole = max(Hole, 1.0 - smoothstep(0.0075, 0.0095, R + Ragged * 0.003)); Steel = max(Steel, 1.0 - smoothstep(0.014, 0.019, R + Ragged * 0.012)); Primer = max(Primer, 1.0 - smoothstep(0.02, 0.028, R + Ragged * 0.022));
            Dull = max(Dull, 1.0 - smoothstep(0.02, 0.06, R));
        }
    }
    return float4(Primer, Steel, Hole, saturate(Dull));
}

// The steel round a bullet hole leans in to it: how far to tip the way P faces.
float3 KdHoles(KD_TEX, float3 P, float3 N, float Row)
{
    float3 Tip = float3(0.0, 0.0, 0.0); int Count = int(KdLine(KD_ARG, Row, 0.0).w + 0.5);
    for (int I = 0; I < 34; I++)
    {
        if (I >= Count) break;
        float4 A = KdLine(KD_ARG, Row, 3.0 + 2.0 * float(I)); if (A.w > 0.5) continue;
        float3 B = KdLine(KD_ARG, Row, 4.0 + 2.0 * float(I)).xyz; if (dot(N, B) > 0.25) continue;
        float3 D = P - A.xyz; if (abs(dot(D, B)) > 0.3) continue;
        D -= B * dot(D, B); float R = length(D);
        if (R < 0.05 && R > 0.0001) Tip -= D / R * (1.0 - smoothstep(0.008, 0.05, R)) * 0.9;
    }
    return Tip;
}

// A star of cracks R out from where glass was struck: rays that fork, and rings between them.
float KdStar(float2 D, float Id, float Wide)
{
    float R = length(D), Turn = atan2(D.y, D.x), W = KdNoise(float3(D * 14.0, Id)) - 0.5, N = Turn * 1.9099 * (R > Wide * 0.3 ? 2.0 : 1.0) + W * 0.35 + Id * 0.37;
    float Arc = abs(frac(N) - 0.5) * R * (R > Wide * 0.3 ? 0.26 : 0.52), Ray = (1.0 - smoothstep(0.0008, 0.0035, Arc)) * step(0.22 * R / Wide, KdHash(float3(floor(N), Id, 2.0)) * (1.25 - R / Wide));
    float Ring = (1.0 - smoothstep(0.0, 0.10, abs(frac(pow(R / Wide, 0.7) * 9.0 + W * 0.5 + KdHash(float3(floor(N), Id, 5.0)) * 0.5) - 0.5))) * (1.0 - smoothstep(Wide * 0.25, Wide * 0.7, R));
    return max(max(Ray, Ring * 0.7), (1.0 - smoothstep(0.0, Wide * 0.12, R)) * 0.85);
}

// Glass at P facing N: how white it is crazed, how much of it has gone, and which way each piece tips. The windscreen holds
// (laminated), the others go (tempered), by which pane it is: crash.mjs glassPanes.
float4 KdGlass(KD_TEX, float3 P, float3 N, float Row)
{
    float4 Head = KdLine(KD_ARG, Row, 0.0), Panes = KdLine(KD_ARG, Row, 1.0), F = KdField(KD_ARG, P, Row);
    bool Side = abs(N.x) > 0.6 && abs(P.x) > Head.x * 0.5;
    float Hit = Side ? (P.x < 0.0 ? Panes.z : Panes.w) : (P.z < 0.0 ? Panes.x : Panes.y), White = 0.0, Gone = 0.0; float2 Tip = float2(0.0, 0.0);
    bool Holds = !Side && P.z < 0.0; float2 At = Side ? P.zy : float2(P.x, P.y * 1.7);
    // Dice: the cells of broken glass.
    float2 Q = At * 62.0, C = floor(Q); float Near = 9.0, Next = 9.0, Id = 0.0;
    for (int J = -1; J <= 1; J++) for (int I = -1; I <= 1; I++)
    {
        float2 G = C + float2(float(I), float(J)); float3 H = float3(G, 3.0); float2 O = float2(KdHash(H), KdHash(H + 19.0)); float R = length(G + O - Q);
        if (R < Near) { Next = Near; Near = R; Id = O.x; } else Next = min(Next, R);
    }
    float Crack = 1.0 - smoothstep(0.0, 0.14, Next - Near);
    int Count = int(Head.w + 0.5);
    for (int K = 0; K < 34; K++)
    {
        if (K >= Count) break;
        float4 A = KdLine(KD_ARG, Row, 3.0 + 2.0 * float(K)); if (A.w > 0.5) continue;
        float3 B = KdLine(KD_ARG, Row, 4.0 + 2.0 * float(K)).xyz, D = P - A.xyz; if (abs(dot(D, B)) > 0.3 || dot(N, B) > 0.25) continue;
        float2 E = At - (Side ? A.zy : float2(A.x, A.y * 1.7)); float R = length(E); if (R > 0.3) continue;
        White = max(White, KdStar(E, float(K) + 1.0, 0.26)); Gone = max(Gone, 1.0 - smoothstep(0.007, 0.010, R));
    }
    if (Hit > 0.01 && Holds)
    {
        // Crazed from two places, where the blow came up through the frame and where a head or the bonnet met it.
        float S = KdHash(float3(Head.x, Panes.x + Head.z, Row * 0.0 + 1.0)) - 0.5; float2 One = At - float2(S * 0.9 + 0.28 * sign(S + 0.01), Head.y * 1.24), Two = At - float2(-S * 0.7, Head.y * 1.12);
        float Close = min(length(One), length(Two));
        White = max(White, max(KdStar(One, 31.0, 0.62), KdStar(Two, 32.0, 0.42) * 0.85)); White = max(White, Crack * (1.0 - smoothstep(0.05, 0.2, Close)) * 0.9); White = max(White, 0.05 + 0.12 * (1.0 - smoothstep(0.1, 0.5, Close)));
        Tip = (float2(Id, KdHash(float3(C, Id))) - 0.5) * 0.12 * (1.0 - smoothstep(0.05, 0.3, Close));
    }
    else if (Hit > 0.01)
    {
        // What is left of a pane that went hangs in its frame, more of it low down and in the corners.
        White = max(White, Crack * 0.9 + 0.3); Tip = (float2(Id, KdHash(float3(C, Id))) - 0.5) * 0.5;
        Gone = max(Gone, step(KdNoise(P * 9.0) * 0.6 + Id * 0.16, 0.56));
    }
    return float4(saturate(White), saturate(Gone), Tip);
}

// A lamp at P: 0 whole, 1 broken (where the body went in at it, or a hole is near).
float KdLamp(KD_TEX, float3 P, float Row)
{
    float Broken = smoothstep(0.035, 0.06, length(KdField(KD_ARG, P, Row).xyz)); int Count = int(KdLine(KD_ARG, Row, 0.0).w + 0.5);
    for (int I = 0; I < 34; I++) { if (I >= Count) break; float4 A = KdLine(KD_ARG, Row, 3.0 + 2.0 * float(I)); if (A.w < 0.5) Broken = max(Broken, 1.0 - smoothstep(0.08, 0.1, length(P - A.xyz))); }
    return Broken;
}
