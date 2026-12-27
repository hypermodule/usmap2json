import * as fzstd from "./lib/fzstd.js";

const UTF8_DECODER = new TextDecoder("utf-8", {fatal: true});
const UTF16_LE_DECODER = new TextDecoder("utf-16le", {fatal: true});

class BinaryReader {
    private readonly bytes: Uint8Array;
    private readonly view: DataView;
    private offset = 0;

    constructor(data: Uint8Array) {
        this.bytes = data;
        this.view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    }

    readU8() {
        const result = this.view.getUint8(this.offset);
        this.offset += 1;
        return result;
    }

    readU16() {
        const result = this.view.getUint16(this.offset, true)
        this.offset += 2;
        return result;
    }

    readU32() {
        const result = this.view.getUint32(this.offset, true);
        this.offset += 4;
        return result;
    }

    readU64() {
        const result = this.view.getBigUint64(this.offset, true);
        this.offset += 8;
        return result;
    }

    readI8() {
        const result = this.view.getInt8(this.offset);
        this.offset += 1;
        return result;
    }

    readI16() {
        const result = this.view.getInt16(this.offset, true);
        this.offset += 2;
        return result;
    }

    readI32() {
        const result = this.view.getInt32(this.offset, true);
        this.offset += 4;
        return result;
    }

    readI64() {
        const result = this.view.getBigInt64(this.offset, true);
        this.offset += 8;
        return result;
    }

    readAsciiString(length: number) {
        let result = "";

        for (let i = 0; i < length; i++) {
            const charCode = this.readU8();
            result += String.fromCharCode(charCode);
        }

        return result;
    }

    readName(nameMap: readonly string[]) {
        const index = this.readI32();
        return 0 <= index && index < nameMap.length ? nameMap[index] : null;
    }

    getRemainingBytes() {
        return this.bytes.subarray(this.offset);
    }

    readBytes(length: number): Uint8Array {
        const value = this.bytes.subarray(this.offset, this.offset + length);
        this.offset += length;
        return value;
    }

    readFString(): string {
        const num = this.readI32();

        if (num === 0) {
            return "";
        }

        if (num > 0) {
            const chars = this.readBytes(num - 1);
            this.readU8(); // Skip null terminator
            return UTF8_DECODER.decode(chars);
        } else {
            const len = -num * 2;
            const wchars = this.readBytes(len - 2);
            this.readU16(); // Skip null terminator
            return UTF16_LE_DECODER.decode(wchars);
        }
    }
}

/* -------- */

enum UsmapVersion {
    Initial,
    PackageVersioning,
    LongFName,
    LargeEnums,
    ExplicitEnumValues,
    EngineVersioning,
    LatestPlusOne,
    Latest = LatestPlusOne - 1
}

enum UsmapCompressionMethod {
    None,
    Oodle,
    Brotli,
    Zstandard
}

/* -------- */

type Guid = [number, number, number, number];

type PackageFileVersion = {
    fileVersionUE4: number;
    fileVersionUE5: number;
}

type CustomVersion = {
    key: Guid;
    version: number;
}

type PackageVersioning = {
    packageVersion: PackageFileVersion;
    customVersions: CustomVersion[];
    netCL: number;
}

type EngineVersion = {
    major: number;
    minor: number;
    patch: number;
    changeList: number;
    branch: string;
}

/* -------- */

enum PropertyTypeKind {
    ByteProperty,
    BoolProperty,
    IntProperty,
    FloatProperty,
    ObjectProperty,
    NameProperty,
    DelegateProperty,
    DoubleProperty,
    ArrayProperty,
    StructProperty,
    StrProperty,
    TextProperty,
    InterfaceProperty,
    MulticastDelegateProperty,
    WeakObjectProperty,
    LazyObjectProperty,
    AssetObjectProperty,
    SoftObjectProperty,
    UInt64Property,
    UInt32Property,
    UInt16Property,
    Int64Property,
    Int16Property,
    Int8Property,
    MapProperty,
    SetProperty,
    EnumProperty,
    FieldPathProperty,
    OptionalProperty,
    Utf8StrProperty,
    AnsiStrProperty,
    ClassProperty,
    MulticastInlineDelegateProperty,
    SoftClassProperty,
    VerseStringProperty,
    VerseDynamicProperty,
    VerseFunctionProperty,
}

type EnumMember = {
    name: string;
    value: number | bigint;
}

type Enum = {
    name: string;
    members: EnumMember[];
}

type AtomicPropertyType = string;

type EnumPropertyType = {
    type: string;
    enumName: string;
    innerType: PropertyType;
}

type StructPropertyType = {
    type: string;
    structType: string;
}

type SequencePropertyType = {
    type: string;
    innerType: PropertyType;
}

type MapPropertyType = {
    type: string;
    innerType: PropertyType;
    valueType: PropertyType;
}

type PropertyType =
    | AtomicPropertyType
    | EnumPropertyType
    | StructPropertyType
    | SequencePropertyType
    | MapPropertyType;

type PropertyInfo = {
    index: number;
    name: string;
    arraySize: number;
    type: PropertyType;
}

type Struct = {
    name: string;
    superType: string | null;
    propertyCount: number;
    properties: PropertyInfo[];
}

type Usmap = {
    engineVersion: EngineVersion | null;
    packageVersioning: PackageVersioning | null;
    names: string[];
    enums: Enum[];
    structs: Struct[];
}

const MAGIC = 0x30C4;

/* -------- */

function readGuid(reader: BinaryReader): Guid {
    const a = reader.readU32();
    const b = reader.readU32();
    const c = reader.readU32();
    const d = reader.readU32();

    return [a, b, c, d];
}

function readCustomVersion(reader: BinaryReader): CustomVersion {
    const key = readGuid(reader);
    const version = reader.readI32();

    return {key, version};
}

function readPackageVersioning(reader: BinaryReader): PackageVersioning {
    const fileVersionUE4 = reader.readI32();
    const fileVersionUE5 = reader.readI32();
    const packageVersion = {fileVersionUE4, fileVersionUE5};

    const numCustomVersions = reader.readI32();
    const customVersions: CustomVersion[] = [];
    for (let i = 0; i < numCustomVersions; i++) {
        customVersions.push(readCustomVersion(reader));
    }

    const netCL = reader.readU32();

    return {packageVersion, customVersions, netCL};
}

function readEngineVersion(reader: BinaryReader): EngineVersion {
    const major = reader.readU16();
    const minor = reader.readU16();
    const patch = reader.readU16();
    const changeList = reader.readU32();
    const branch = reader.readFString();

    return {major, minor, patch, changeList, branch};
}

/* -------- */

function readPropertyType(reader: BinaryReader, nameMap: readonly string[]): PropertyType {
    const kind = reader.readU8();
    const type = PropertyTypeKind[kind];

    switch (kind) {
        case PropertyTypeKind.EnumProperty: {
            const innerType = readPropertyType(reader, nameMap);
            const enumName = reader.readName(nameMap)!;
            return {type, enumName, innerType};
        }
        case PropertyTypeKind.StructProperty: {
            const structType = reader.readName(nameMap)!;
            return {type, structType};
        }
        case PropertyTypeKind.SetProperty:
        case PropertyTypeKind.ArrayProperty:
        case PropertyTypeKind.OptionalProperty: {
            const innerType = readPropertyType(reader, nameMap);
            return {type, innerType};
        }
        case PropertyTypeKind.MapProperty: {
            const innerType = readPropertyType(reader, nameMap);
            const valueType = readPropertyType(reader, nameMap);
            return {type, innerType, valueType};
        }
        default:
            return type;
    }
}

function readPropertyInfo(reader: BinaryReader, nameMap: readonly string[]): PropertyInfo {
    const index = reader.readU16();
    const arraySize = reader.readU8();
    const name = reader.readName(nameMap)!;
    const type = readPropertyType(reader, nameMap);

    return {index, name, arraySize, type};
}

function readStruct(reader: BinaryReader, nameMap: readonly string[]): Struct {
    const name = reader.readName(nameMap)!;
    const superType = reader.readName(nameMap);
    const propertyCount = reader.readU16();
    const serializablePropertyCount = reader.readU16();

    const properties: PropertyInfo[] = [];
    for (let i = 0; i < serializablePropertyCount; i++) {
        properties.push(readPropertyInfo(reader, nameMap));
    }

    return {name, superType, propertyCount, properties};
}

function parseUsmapBody(version: UsmapVersion, data: Uint8Array): Usmap {
    const reader = new BinaryReader(data);

    const numNames = reader.readU32();
    const nameMap: string[] = [];
    for (let i = 0; i < numNames; i++) {
        const nameLength = version >= UsmapVersion.LongFName ? reader.readU16() : reader.readU8();
        nameMap.push(reader.readAsciiString(nameLength));
    }

    const numEnums = reader.readU32();
    const enums = new Map<string, Enum>();
    for (let i = 0; i < numEnums; i++) {
        const enumName = reader.readName(nameMap)!;

        const numMembers = version >= UsmapVersion.LargeEnums ? reader.readU16() : reader.readU8();
        
        const members: EnumMember[] = [];
        if (version >= UsmapVersion.ExplicitEnumValues) {
            for (let i = 0; i < numMembers; i++) {
                const value = reader.readU64();
                const name = reader.readName(nameMap)!;
                members.push({name, value});
            }
        } else {
            for (let i = 0; i < numMembers; i++) {
                const memberName = reader.readName(nameMap)!;
                members.push({name: memberName, value: i });
            }
        }

        if (!enums.has(enumName)) {
            enums.set(enumName, {name: enumName, members});
        }
    }

    const numStructs = reader.readU32();
    const structs = new Map<string, Struct>();
    for (let i = 0; i < numStructs; i++) {
        const struct = readStruct(reader, nameMap);
        structs.set(struct.name, struct);
    }

    return {
        engineVersion: null,
        packageVersioning: null,
        names: nameMap,
        enums: [...enums.values()],
        structs: [...structs.values()]
    }
}

function parseUsmap(data: Uint8Array): Usmap {
    const reader = new BinaryReader(data);

    const magic = reader.readU16();
    if (magic !== MAGIC) {
        throw new Error(".usmap has invalid magic: " + magic);
    }

    const usmapVersion = reader.readU8();
    if (usmapVersion > UsmapVersion.Latest) {
        throw new Error("Unsupported .usmap version: " + usmapVersion);
    }

    let hasVersioning = false;
    if (usmapVersion >= UsmapVersion.PackageVersioning) {
        const b = reader.readI32();
        hasVersioning = b === 1;
    }

    let engineVersion: EngineVersion | null = null;
    let packageVersioning: PackageVersioning | null = null;
    if (hasVersioning) {
        if (usmapVersion >= UsmapVersion.EngineVersioning) {
            engineVersion = readEngineVersion(reader);
        }

        packageVersioning = readPackageVersioning(reader);
    }

    const compressionMethod = reader.readU8();
    const sizeCompressed = reader.readU32();
    const sizeDecompressed = reader.readU32();

    const body = reader.getRemainingBytes();

    let uncompressed: Uint8Array;
    switch (compressionMethod) {
        case UsmapCompressionMethod.None:
            if (sizeCompressed !== sizeDecompressed) {
                throw new Error("No compression specified but sizeCompressed != sizeDecompressed");
            }
            uncompressed = body.slice();
            break;
        case UsmapCompressionMethod.Oodle:
            throw new Error(".usmap uses Oodle compression, which is unsupported");
        case UsmapCompressionMethod.Brotli:
            uncompressed = (window as any).brotli.decompress(body);
            break;
        case UsmapCompressionMethod.Zstandard:
            uncompressed = fzstd.decompress(body, null);
            break;
        default:
            throw new Error("Unsupported compression method: " + compressionMethod);
    }

    const result = parseUsmapBody(usmapVersion, uncompressed);
    result.engineVersion = engineVersion;
    result.packageVersioning = packageVersioning;
    return result;
}

function jsonifyUsmap(usmap: Usmap): string {
    let repr = {
        engineVersion: usmap.engineVersion ?? undefined,
        packageVersioning: usmap.packageVersioning ?? undefined,
        enums: usmap.enums,
        structs: usmap.structs
    };

    const replacer = (key: any, value: any) => {
        if (typeof value === "bigint") {
            if (Number.MIN_SAFE_INTEGER <= value && value <= Number.MAX_SAFE_INTEGER) {
                return Number(value);
            } else {
                return value.toString();
            }
        }
        return value;
    };

    return JSON.stringify(repr, replacer, 2);
}

export { parseUsmap, jsonifyUsmap };